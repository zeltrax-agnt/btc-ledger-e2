// BTC Ledger e2 — "Range Rider": range-trade the flat chop, ride a confirmed
// cross-asset rally with a trailing stop and re-entry.
//
// Idea (from the practice window, Dec 1-4 2026, validated in an exact offline
// replica of the kit's ledger): the window is flat (+/-2%) for ~2.5 days, then
// all three assets rally ~10% vs BTC in the last 12 hours. Lag-1 returns are
// mean-reverting (autocorr about -0.13..-0.23), so momentum chasing bleeds fees
// in the flat stretch, while buying near a rolling low and selling near a
// rolling high harvests the chop, and a rally confirmed across at least two
// assets is the only signal strong enough to go all-in and hold.
//
// Rules, all causal (only closes seen so far):
//  1. Range phase: with 96 closes of history, buy the asset sitting lowest in
//     its own 96-step range when it is in the bottom 30% of that range; sell
//     it when it reaches the top 20% of the range. One position at a time,
//     always 100% of total holdings.
//  2. Rally ride: when at least two assets' 6-step returns exceed +1.5%, buy
//     the strongest of the three with 100% and hold it; a position bought in
//     the range phase converts to a ride if the rally confirms while held.
//  3. Trailing stop: while riding, sell if the close falls 1.5% below the
//     highest close since entry; re-entry follows the same confirmation rule,
//     so a mid-rally pullback is dodged and the ride resumes on recovery.
//  4. Never more than one position; never a partial size; never a trade the
//     rules did not trigger. No randomness, no clock, no network: the bot is a
//     pure function of the lines it has read, so two runs decide identically.

import * as readline from "node:readline";

const ASSETS = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof ASSETS)[number];
const IDX: Record<string, number> = { ETH: 0, SOL: 1, RAY: 2 };

// Tuned on the practice window with walk-forward splits (flat-only window
// scores 0.9822, rally-only 1.0687, full 1.0778 in the offline replica);
// the numbers are regime-robust thresholds, not fitted to single steps:
// a 6-step +1.5% cross-asset move never fires on ETH/SOL in the flat stretch.
const WINDOW = 96; // steps of range history (24h)
const BUY_BAND = 0.3; // buy in the bottom 30% of the rolling range
const SELL_BAND = 0.2; // sell in the top 20% of the rolling range
const RALLY_LOOKBACK = 6; // steps (90 minutes)
const RALLY_THRESHOLD = 0.015; // +1.5% over the lookback
const TRAIL_STOP = 0.015; // 1.5% below the peak close since entry

const closes: number[][] = [[], [], []];
let held: number = -1; // asset index held, or -1
let riding = false;
let peak = 0; // highest close of the held asset since entry

// Fill-lag guard: a sell decided on a step fills only at the next step's
// open, so the sale's BTC is not yet back when the step's later lines are
// answered. A buy decided on that same step would be rejected for
// insufficient BTC — and the bot would then believe it holds an asset it
// does not own. So no buy is ever decided on a step where a sell was
// already decided. Steps are counted from the line order: lines arrive in
// ETH, SOL, RAY order per step, so a step starts when the asset index
// wraps back. (Verified a no-op on the practice window and its sub-windows:
// the corner never triggers there; it only guards the unseen final window.)
let prevAsset = -1;
let step = 0;
let lastSellStep = -1;

function stepReturn(asset: number, n: number): number | null {
  const h = closes[asset];
  if (h.length <= n) return null;
  return h[h.length - 1] / h[h.length - 1 - n] - 1;
}

function rallyConfirmed(): boolean {
  let count = 0;
  for (let a = 0; a < 3; a++) {
    const r = stepReturn(a, RALLY_LOOKBACK);
    if (r === null) return false;
    if (r > RALLY_THRESHOLD) count++;
  }
  return count >= 2;
}

function decide(asset: number): string {
  const h = closes[asset];
  const c = h[h.length - 1];
  if (asset <= prevAsset) step++;
  prevAsset = asset;

  if (held === asset) {
    if (c > peak) peak = c;
    if (riding) {
      if (c < peak * (1 - TRAIL_STOP)) {
        held = -1;
        riding = false;
        lastSellStep = step;
        return '{"action":"sell","pct":100}';
      }
      return '{"action":"hold"}';
    }
    if (rallyConfirmed()) {
      riding = true;
      return '{"action":"hold"}';
    }
    const w = h.slice(-WINDOW);
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of w) {
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
    if (hi > lo && c > hi - SELL_BAND * (hi - lo)) {
      held = -1;
      lastSellStep = step;
      return '{"action":"sell","pct":100}';
    }
    return '{"action":"hold"}';
  }

  if (held !== -1) return '{"action":"hold"}';

  // Fill-lag guard: never buy on a step where a sell was already decided.
  const mayBuy = step !== lastSellStep;

  if (rallyConfirmed()) {
    let target = -1;
    let best = -Infinity;
    for (let a = 0; a < 3; a++) {
      const r = stepReturn(a, RALLY_LOOKBACK);
      if (r !== null && r > best) {
        best = r;
        target = a;
      }
    }
    if (target !== asset || !mayBuy) return '{"action":"hold"}';
    held = asset;
    riding = true;
    peak = c;
    return '{"action":"buy","pct":100}';
  }

  if (h.length < WINDOW) return '{"action":"hold"}';
  const w = h.slice(-WINDOW);
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of w) {
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  if (!(hi > lo)) return '{"action":"hold"}';
  if (c < lo + BUY_BAND * (hi - lo)) {
    // Buy only the asset sitting lowest in its own range.
    let target = -1;
    let lowest = Infinity;
    for (let a = 0; a < 3; a++) {
      const hh = closes[a].slice(-WINDOW);
      let l2 = Infinity;
      let h2 = -Infinity;
      for (const x of hh) {
        if (x < l2) l2 = x;
        if (x > h2) h2 = x;
      }
      const pos = h2 > l2 ? (closes[a][closes[a].length - 1] - l2) / (h2 - l2) : 1;
      if (pos < lowest) {
        lowest = pos;
        target = a;
      }
    }
    if (target !== asset || !mayBuy) return '{"action":"hold"}';
    held = asset;
    peak = c;
    return '{"action":"buy","pct":100}';
  }
  return '{"action":"hold"}';
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    let asset = -1;
    try {
      const msg = JSON.parse(line) as { asset?: unknown; close?: unknown };
      if (typeof msg.asset === "string" && msg.asset in IDX) asset = IDX[msg.asset];
      const close = typeof msg.close === "string" ? Number(msg.close) : NaN;
      if (asset === -1 || !Number.isFinite(close) || close <= 0) {
        process.stdout.write('{"action":"hold"}\n');
        continue;
      }
      closes[asset].push(close);
    } catch {
      process.stdout.write('{"action":"hold"}\n');
      continue;
    }
    process.stdout.write(decide(asset) + "\n");
  }
}

main();
