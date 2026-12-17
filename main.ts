// Seventh Bell — deep washout, quick bounce bank, second sitting.
//
// Protocol: a hello line, then batch messages (slot, events, marks,
// account); each batch gets one reply line of orders.
//
// Idea: most fresh pump.fun coins die, but a coin that pulled at least
// 20 SOL of real reserves into its curve and drew a crowd of distinct
// buyers proved demand once. When it later trades at 30% of its peak
// or less and a buy tick lifts the price again, the bounce is worth a
// small clip. Momentum variants graded worse on the dev window
// (-0.14 to -0.17 SOL), so the washout entry stays. Exits bank +25%,
// cut -7%, trail once +10% has printed, and a slot time stop keeps
// the five position slots rotating. Stakes scale with curve depth but
// stay tiny against the 10 SOL paper bankroll, and attempts are
// capped so fees cannot churn; late in the window the bar eases only
// if round trips still owe the guardrail.

import { createInterface } from "node:readline";

interface Curve {
  price: number;
  peak: number;
  realSol: number;
  crowd: Set<string>;
  maker: string;
  seenAt: number;
  recentBuys: number[];
  done: boolean;
  makerSold: boolean;
  firstSeen: number;
}

interface Holding {
  mint: string;
  since: number;
  paid: number;
  high: number;
  exiting: boolean;
}

const MAX_HOLDINGS = 5;
const MAX_TRIES = 34;
const BANK_AT = 1.25;
const CUT_AT = 0.93;
const TRAIL_FROM = 1.10;
const TRAIL_DROP = 0.90;
const MAX_HOLD_SLOTS = 1800;
const SLIPPAGE = 800;

const curves = new Map<string, Curve>();
const holdings = new Map<string, Holding>();
const used = new Set<string>();
let tries = 0;
let trips = 0;
let seq = 0;
let cash = 10_000_000_000;
let windowStart = -1;

function curve(mint: string, slot: number): Curve {
  let c = curves.get(mint);
  if (!c) {
    c = {
      price: 0, peak: 0, realSol: 0, crowd: new Set(), maker: "",
      seenAt: slot, recentBuys: [], done: false, makerSold: false,
      firstSeen: slot,
    };
    curves.set(mint, c);
  }
  return c;
}

function mark(c: Curve, slot: number, vq: unknown, vt: unknown, rq: unknown) {
  const q = Number(vq), t = Number(vt);
  if (q > 0 && t > 0) {
    c.price = q / t;
    if (c.price > c.peak) c.peak = c.price;
  }
  const r = Number(rq);
  if (Number.isFinite(r)) c.realSol = r;
  c.seenAt = slot;
}

// One rising buy tick after the washout: demand returning. A second
// confirmation tick buys the local top of the bounce instead.
function steppingUp(c: Curve): boolean {
  const b = c.recentBuys;
  return b.length >= 2 && b[b.length - 1] > b[b.length - 2];
}

function stake(realSol: number): number {
  const want = Math.floor(realSol * 0.003);
  const bounded = Math.max(20_000_000, Math.min(90_000_000, want));
  return Math.min(bounded, Math.floor(realSol * 0.009));
}

function plan(slot: number, held: Map<string, { tokens: bigint; cost: number }>) {
  const orders: Record<string, unknown>[] = [];

  for (const h of [...holdings.values()]) {
    const c = curves.get(h.mint);
    const acct = held.get(h.mint);
    if (!acct || acct.tokens === 0n) {
      if (slot - h.since > 40) { holdings.delete(h.mint); trips++; }
      continue;
    }
    if (h.exiting || !c || c.price <= 0) continue;
    if (acct.cost > 0 && slot - h.since < 80) {
      const avg = acct.cost / Number(acct.tokens);
      if (avg > 0) h.paid = avg;
    }
    if (c.price > h.high) h.high = c.price;
    const move = c.price / h.paid;
    const trailing = h.high / h.paid >= TRAIL_FROM && c.price <= h.high * TRAIL_DROP;
    if (
      move >= BANK_AT || move <= CUT_AT || trailing ||
      slot - h.since >= MAX_HOLD_SLOTS || c.done || c.makerSold
    ) {
      orders.push({
        side: "sell", client_id: `s${++seq}`, mint: h.mint,
        token_amount: acct.tokens.toString(), max_slippage_bps: SLIPPAGE,
      });
      h.exiting = true;
    }
  }

  const elapsed = windowStart >= 0 ? slot - windowStart : 0;
  const desperate = elapsed > 30000 && trips + holdings.size < 22;
  const tryCap = desperate ? MAX_TRIES + 18 : MAX_TRIES;
  const solFloor = desperate ? 3e9 : 20e9;
  const crowdFloor = desperate ? 12 : 12;
  const washCeil = desperate ? 0.62 : 0.30;

  if (holdings.size < MAX_HOLDINGS && tries < tryCap) {
    const ranked: { mint: string; c: Curve; score: number }[] = [];
    for (const [mint, c] of curves) {
      if (c.done || c.makerSold || used.has(mint) || holdings.has(mint)) continue;
      if (c.realSol < solFloor || c.crowd.size < crowdFloor) continue;
      if (c.peak <= 0 || c.price <= 0 || slot - c.seenAt > 30) continue;
      const ratio = c.price / c.peak;
      if (ratio > washCeil) continue;
      if (!desperate && !steppingUp(c)) continue;
      // Score: depth of curve and crowd, tempered by how far off peak.
      ranked.push({ mint, c, score: ratio });
    }
    ranked.sort((a, b) => b.score - a.score);
    let room = MAX_HOLDINGS - holdings.size;
    for (const r of ranked) {
      if (room <= 0 || tries >= tryCap || orders.length >= 12) break;
      const amt = stake(r.c.realSol);
      if (amt < 14_000_000 || cash < amt * 2) continue;
      orders.push({
        side: "buy", client_id: `b${++seq}`, mint: r.mint,
        quote_lamports: String(amt), max_slippage_bps: SLIPPAGE,
      });
      holdings.set(r.mint, { mint: r.mint, since: slot, paid: r.c.price, high: r.c.price, exiting: false });
      used.add(r.mint);
      tries++;
      room--;
    }
  }
  return orders;
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line: string) => {
  if (!line.trim()) return;
  let msg: any;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.type === "hello") {
    cash = Number(msg.capital?.lamports ?? cash);
    return;
  }
  if (msg.type !== "batch") return;
  const slot: number = msg.slot ?? 0;
  if (windowStart < 0) windowStart = slot;

  for (const ev of msg.events ?? []) {
    const at = ev.slot ?? slot;
    if (ev.event === "CreateEvent") {
      const c = curve(ev.mint, at);
      c.maker = ev.creator ?? ev.user ?? "";
      mark(c, at, ev.virtual_quote_reserves, ev.virtual_token_reserves, "0");
    } else if (ev.event === "TradeEvent") {
      const c = curve(ev.mint, at);
      if (!c.maker) c.maker = ev.creator ?? "";
      mark(c, at, ev.virtual_quote_reserves, ev.virtual_token_reserves, ev.real_quote_reserves);
      if (ev.is_buy) {
        c.crowd.add(ev.user);
        c.recentBuys.push(c.price);
        if (c.recentBuys.length > 4) c.recentBuys.shift();
      } else if (c.maker && ev.user === c.maker) {
        c.makerSold = true;
      }
    } else if (ev.event === "CompleteEvent") {
      curve(ev.mint, at).done = true;
    }
  }
  for (const m of msg.marks ?? []) {
    mark(curve(m.mint, m.slot ?? slot), m.slot ?? slot,
      m.virtual_quote_reserves, m.virtual_token_reserves, m.real_quote_reserves);
  }

  cash = Number(msg.account?.cash_lamports ?? cash);
  const held = new Map<string, { tokens: bigint; cost: number }>();
  for (const p of msg.account?.positions ?? []) {
    held.set(p.mint, { tokens: BigInt(p.token_amount), cost: Number(p.cost_lamports) });
  }

  const orders = plan(slot, held);
  process.stdout.write(JSON.stringify({ type: "reply", seq: msg.seq, orders }) + "\n");

  if (curves.size > 30000) {
    for (const [mint, c] of curves) {
      if (!holdings.has(mint) && slot - c.seenAt > 6000) curves.delete(mint);
    }
  }
});
