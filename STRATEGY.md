# BTC Ledger e2 — "Range Rider"

## How the bot decides

The bot trades ETH, SOL and RAY against BTC on 15-minute candles, starting
from 1 BTC. It is a pure function of the closes it has read so far: no
randomness, no clock, no network, no model calls. Every decision is one of
`hold`, `buy 100%` or `sell 100%` of total holdings; it never holds more than
one asset at a time and never uses a partial size.

The practice window (Dec 1–4, 2026) has two regimes, and the bot has one
mode per regime:

1. **Range phase (flat market).** Prices oscillate within about +/-2% for
   ~2.5 days, and 15-minute returns are mean-reverting (lag-1 autocorrelation
   roughly -0.13 to -0.23). Chasing momentum there bleeds the 0.3% fee on
   every round trip, so the bot instead buys the asset sitting lowest in its
   own 96-step (24h) range when it is in the bottom 30% of that range, and
   sells it when it reaches the top 20% of the range. This harvests the chop
   instead of paying for it.

2. **Rally ride (confirmed breakout).** In the last ~12 hours all three
   assets rally ~10% vs BTC together. A rally is *confirmed* only when at
   least two assets' 6-step (90-minute) returns exceed +1.5% — a bar that
   ETH and SOL never clear in the flat stretch, so the signal cannot fire on
   single-asset noise. On confirmation the bot buys the strongest of the
   three with 100% and holds it. A range position converts to a ride if the
   rally confirms while it is held.

3. **Trailing stop with re-entry.** While riding, the bot sells if the close
   falls 1.5% below the highest close since entry. That dodges the mid-rally
   pullbacks (the practice rally has a -3.4% grind in its middle), and the
   ride resumes as soon as the rally re-confirms, so the bot does not sit in
   BTC while the rally continues.

## Why this, and not a fitted schedule

The top practice scores (~1.43) come from ~24-leg schedules tuned to the
exact dev candles; those legs are not predictable from past data (next-step
returns are not forecastable from past returns at this horizon — the
mean-reversion edge is small and the momentum edge is negative), so a
dev-fitted schedule is expected to collapse on the unseen Dec 11–14 window.
This bot instead uses only regime-robust rules: range bands from a full day
of history, a cross-asset confirmation bar, and a trailing stop. It is
deliberately boring: it would rather sit in BTC (score 1.0) than pay fees
for noise.

## Practice results (exact offline replica of the kit ledger)

- Full window (Dec 1–4): score **1.0778**, final BTC **1.1069**, worst
  drawdown **2.62%**, 8 trades. Entry 1 of this bounty scored 1.0720, so
  this is only a small improvement on practice — see the verdict note in the
  build report.
- Flat-only window (Dec 1–3.5): score 0.9822 — the range trades earn
  +0.87% of final BTC but cost 2.62% of drawdown there, so in a window with
  no rally this bot scores below holding BTC.
- Rally-only window (last 72 steps): score 1.0687, final BTC 1.0907,
  drawdown 2.02%.
- First half (Dec 1–2.5): score 0.9946, 1 trade — it mostly stays out.

## Limits

- One position, full size: a mid-rally pullback in the ridden asset is the
  main drawdown source (2.62% on practice).
- The bot cannot know the window has ended, so a buy decided on the last
  step is simply rejected by the replay and changes nothing.
- Fill lag: a sell fills at the next step's open, so the bot never buys on
  a step where it already decided a sell — such a buy would be rejected
  for insufficient BTC. Steps are counted from the line order (ETH, SOL,
  RAY per step).
- Fills happen at the next candle's open, so every signal acts one step
  late; the thresholds above are set with that lag in mind.
