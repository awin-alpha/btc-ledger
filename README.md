[![make.fun bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![make.fun rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/awin-alpha/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![make.fun reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/awin-alpha/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger — trend-following bot with drawdown discipline

Entry for the make.fun bounty "BTC Ledger: Trade 3 Assets, Keep the Most BTC".
The bot trades ETH, SOL and RAY quoted in BTC, one JSON decision per candle,
and is scored on final BTC x (1 - worst drawdown).

**Approach.** Fast/slow EMA trend signals (8/32) with a 16-step momentum gate,
pyramiding into strength only, an exact BigInt replica of the contest ledger
for position accounting, a 5% hard stop, a 6%-drawdown brake with cooldown —
and exit hysteresis: a trend break must persist for 4 consecutive candles
before the bot sells, which removes the fee-churn whipsaw that sinks naive
momentum bots. No martingale, no all-in sizing.

Full rationale: [STRATEGY.md](STRATEGY.md). Development record and the
variant sweep behind the final parameters: [DEVLOG.md](DEVLOG.md).

**Local grade (kit practice window):** score 0.9969 BTC (final balance 1.0330,
worst drawdown 3.49%, 33 trades) against the house momentum baseline's
0.6209 — about +61%.
