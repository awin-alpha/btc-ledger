# Strategy — BTC Ledger: trend-following with drawdown discipline

The score is the final BTC multiplied by one minus the worst drawdown of the
equity curve, so the bot plays two games at once: be long the assets that are
beating BTC while they are beating it, and never let the equity curve fall
far from its peak.

**Signals (per asset, on its BTC-quoted closes).** A fast EMA (8 steps, 2h)
and a slow EMA (32 steps, 8h), plus momentum over the last 16 steps (4h). No
entries for the first 40 steps while the averages settle.

**Entries.** When an asset is not held, its close is above its slow EMA, the
fast EMA is above the slow EMA, and 4h momentum exceeds +0.4%, the bot buys
30% of total holdings. While held, if momentum exceeds +2% and the position
is still under 50% of holdings, it adds 20% (pyramiding into strength only —
never averaging down, no martingale).

**Exits, with hysteresis.** A single dip does not exit a position: the trend
break (close below the fast EMA, or the fast EMA crossing below the slow
EMA) must read on 4 consecutive lines of that asset before the bot sells
100%. After any exit the asset is left alone for 8 steps before it can be
re-entered. One thing is never confirmed: a hard stop — a close 5% under
the position's average entry price sells immediately.

**The brake.** The bot keeps an exact internal replica of the ledger
(BigInt arithmetic: balances, quantities, pending fills at the next open,
the 0.3% fee), so it knows its own equity at every step. If equity at a
step's close is 6% or more under its running peak, the bot liquidates
everything and takes no new entries for 48 steps (12h).

**Discipline.** One order per asset at a time; a buy is only sent when its
spend fits the BTC balance net of buys still waiting to fill; no new
entries after step 276 of the 288-step window. The bot is deterministic:
it reads no clock and uses no randomness, so its two graded runs agree
line for line.

**Practice-window result (kit grade-local, dev dataset 2026-12-01 to
2026-12-04):** score 0.9969 BTC (final 1.0330 BTC, worst drawdown 3.49%,
33 trades) against the house momentum baseline's 0.6209 BTC on the same
window.
