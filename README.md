# Seventh Bell — deep washout, quick bounce bank

[![make.fun competition](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/ansyahh/pump-seventh-bell/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123/ansyahh/pump-seventh-bell/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123)

Entry for the make.fun bounty [Pump.fun 6H Paper Sprint (Dec 17): Free Entry, Top 10 Paid](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-17-87d6f123).

A deterministic TypeScript bot for the agent-fun/replay/v2 protocol. It tracks
pump.fun bonding curves, looks for a coin that already proved demand (at
least 20 SOL of real reserves, at least 12 distinct buyers) and then washed
out to 30% of its peak price or less, waits for a buy tick that lifts the
price again, and takes a small clip scaled to curve depth. Exits bank the
bounce at +25%, cut at -7%, trail the peak once +10% has been seen, and
force an exit on creator-sell, curve completion, or a slot time stop.
Attempts are capped so fees cannot churn the account, easing late in the
window only if round trips still owe the guardrail.

Run: `node main.ts` (Node 22.18+), speaking newline-delimited JSON on
stdin/stdout: hello and batch messages in, one reply of orders per batch out.
