// BTC Ledger entry: trend-following with drawdown discipline.
// Per asset it follows the trend of its BTC-quoted closes (fast/slow EMA cross with a
// momentum gate), sizes entries at a fixed share of total holdings, and brakes the
// whole book (exit all, cool down) when equity draws down past a limit from its peak:
// the score is final BTC times one minus the worst drawdown, so capital preservation
// is half the game.
//
// Exits carry hysteresis, because whipsaw churn was the practice window's biggest
// cost: a trend break (close under the fast EMA, or the fast EMA under the slow one)
// must read on 4 consecutive lines of that asset before the position is sold, and
// after any exit the asset cannot be re-entered for 8 steps. The one exit that is
// never confirmed is the hard stop, 5% under the average entry, which sells at once.
//
// It keeps an exact internal replica of the ledger (BigInt throughout) so sizing,
// stops and the brake read the same numbers the replay will. Deterministic: no
// clock, no randomness. See STRATEGY.md for the full description.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;

// ---- parameters ----
const EMA_FAST = 8;          // steps (2h)
const EMA_SLOW = 32;         // steps (8h)
const WARMUP = 40;           // closes before any entry
const MOM_STEPS = 16;        // momentum lookback (4h)
const MOM_MIN = 0.004;       // entry needs momentum above +0.4%
const ENTRY_PCT = 30;        // first entry size, % of total holdings
const ADD_PCT = 20;          // pyramid add size
const ADD_MOM = 0.02;        // pyramid needs momentum above +2%
const ADD_CAP = 0.5;         // pyramid only while the position is under 50% of holdings
const STOP_LOSS = 0.05;      // hard stop: close 5% under average entry
const BRAKE_DD = 0.06;       // equity drawdown from peak that triggers the brake
const BRAKE_COOLDOWN = 48;   // steps (12h) with no new entries after a brake
const LAST_ENTRY_STEP = 276; // no new entries after this step (window is 288 steps)

const HOLD = { action: 'hold' } as const;
const value = (q: bigint, p: bigint): bigint => (q * p) / PBTC;

interface Pending { side: 'buy' | 'sell'; t: number; spend: bigint; qty: bigint }
interface AssetState {
  qty: bigint;            // 1e-12 units held (filled only)
  lastClose: bigint;      // latest close, pBTC
  pending: Pending | null;
  closes: number[];       // close history as floats (BTC), for signals
  emaFast: number; emaSlow: number;
  avgEntry: number;       // average entry price (float pBTC) of the open position
  breakCount: number;     // consecutive lines the trend-break exit has read true
  cooldownUntil: number;  // step until which re-entry is blocked after an exit
  entryCostQty: number;   // float qty backing avgEntry
}
const assets = new Map<string, AssetState>();
let btc = PBTC;
let pendingBuySpend = 0n;
let stepCount = 0;
let lastT = -1;
let peakEquity = PBTC;
let brakeUntilStep = -1;
let liquidate = false;

function state(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { qty: 0n, lastClose: 0n, pending: null, closes: [], emaFast: 0, emaSlow: 0, avgEntry: 0, entryCostQty: 0, breakCount: 0, cooldownUntil: -1 };
    assets.set(asset, s);
  }
  return s;
}
function equity(): bigint {
  let e = btc;
  for (const s of assets.values()) if (s.qty > 0n && s.lastClose > 0n) e += value(s.qty, s.lastClose);
  return e;
}

/** Process the pending order of one asset against the candle that just arrived. */
function settle(s: AssetState, t: number, open: bigint) {
  const p = s.pending;
  if (p === null) return;
  s.pending = null;
  if (t === p.t + STEP_MS) {
    if (p.side === 'buy') {
      pendingBuySpend -= p.spend;
      const qty = ((p.spend * FEE_NUM) / FEE_DEN) * PBTC / open;
      if (qty > 0n) {
        btc -= p.spend;
        const q = Number(qty) / 1e12;
        const effPrice = Number(p.spend) / q; // pBTC per unit, fee included
        s.avgEntry = s.entryCostQty > 0 ? (s.avgEntry * s.entryCostQty + effPrice * q) / (s.entryCostQty + q) : effPrice;
        s.entryCostQty += q;
        s.qty += qty;
      }
    } else {
      const qty = p.qty > s.qty ? s.qty : p.qty;
      if (qty > 0n) {
        btc += (value(qty, open) * FEE_NUM) / FEE_DEN;
        s.qty -= qty;
        if (s.qty === 0n) { s.avgEntry = 0; s.entryCostQty = 0; }
        else s.entryCostQty *= Number(s.qty) / Number(s.qty + qty);
      }
    }
  } else if (p.side === 'buy') {
    pendingBuySpend -= p.spend; // rejected (no candle at the fill step): nothing changed
  }
}

/** Step boundary: update the equity peak and the drawdown brake. */
function onStepEnd() {
  const e = equity();
  if (e > peakEquity) peakEquity = e;
  if (peakEquity > 0n && Number(e) < Number(peakEquity) * (1 - BRAKE_DD) && stepCount > brakeUntilStep) {
    liquidate = true;
    brakeUntilStep = stepCount + BRAKE_COOLDOWN;
  }
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try { c = JSON.parse(line); } catch { return HOLD; }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' ||
      !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const tt = t as number;
  if (tt !== lastT) { if (lastT !== -1) onStepEnd(); lastT = tt; stepCount++; }
  const s = state(asset);
  const o = BigInt(open), cl = BigInt(close);
  settle(s, tt, o);
  s.lastClose = cl;
  const px = Number(cl) / 1e12;
  s.closes.push(px);
  const kf = 2 / (EMA_FAST + 1), ks = 2 / (EMA_SLOW + 1);
  s.emaFast = s.closes.length === 1 ? px : px * kf + s.emaFast * (1 - kf);
  s.emaSlow = s.closes.length === 1 ? px : px * ks + s.emaSlow * (1 - ks);
  if (s.pending !== null) return HOLD; // one order at a time per asset

  const held = s.qty > 0n;
  if (liquidate) {
    if (held) {
      s.cooldownUntil = stepCount + 8;
      const e = equity();
      const qty = (e * 100n / 100n) * PBTC / cl;
      s.pending = { side: 'sell', t: tt, spend: 0n, qty: qty > s.qty ? s.qty : qty };
      return { action: 'sell', pct: 100 };
    }
    if ([...assets.values()].every((x) => x.qty === 0n)) liquidate = false;
    return HOLD;
  }
  if (held) {
    const stopHit = s.avgEntry > 0 && Number(cl) < s.avgEntry * (1 - STOP_LOSS);
    const trendBreak = px < s.emaFast || s.emaFast < s.emaSlow;
    s.breakCount = trendBreak ? s.breakCount + 1 : 0;
    if (stopHit || s.breakCount >= 4) {
      s.cooldownUntil = stepCount + 8;
      const e = equity();
      const qty = (e * 100n / 100n) * PBTC / cl;
      s.pending = { side: 'sell', t: tt, spend: 0n, qty: qty > s.qty ? s.qty : qty };
      return { action: 'sell', pct: 100 };
    }
    // pyramid: strong trend, position still small
    const n = s.closes.length;
    if (n > MOM_STEPS && stepCount <= LAST_ENTRY_STEP && stepCount > brakeUntilStep) {
      const mom = px / s.closes[n - 1 - MOM_STEPS] - 1;
      const e = equity();
      const weight = Number(value(s.qty, cl)) / Number(e);
      if (mom > ADD_MOM && weight < ADD_CAP && px > s.emaSlow && s.emaFast > s.emaSlow) {
        const spend = (e * BigInt(ADD_PCT)) / 100n;
        if (spend > 0n && spend <= btc - pendingBuySpend) {
          s.pending = { side: 'buy', t: tt, spend, qty: 0n };
          pendingBuySpend += spend;
          return { action: 'buy', pct: ADD_PCT };
        }
      }
    }
    return HOLD;
  }
  // not held: look for an entry
  const n = s.closes.length;
  if (n < WARMUP || n <= MOM_STEPS || stepCount > LAST_ENTRY_STEP || stepCount <= brakeUntilStep || stepCount <= s.cooldownUntil) return HOLD;
  const mom = px / s.closes[n - 1 - MOM_STEPS] - 1;
  if (px > s.emaSlow && s.emaFast > s.emaSlow && mom > MOM_MIN) {
    const e = equity();
    const spend = (e * BigInt(ENTRY_PCT)) / 100n;
    if (spend > 0n && spend <= btc - pendingBuySpend) {
      s.pending = { side: 'buy', t: tt, spend, qty: 0n };
      pendingBuySpend += spend;
      return { action: 'buy', pct: ENTRY_PCT };
    }
  }
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
