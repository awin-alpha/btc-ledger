# Development log — how this entry was built and tuned

## Reading the harness first

Before writing any strategy code I unpacked the kit's harness source and
read the ledger implementation line by line, because the exact fill and
fee semantics decide what a strategy can and cannot do:

- Orders answer the candle they are decided on and fill at the NEXT
  candle's open, with a 0.3% fee taken on both sides.
- A buy's spend is a percentage of total holdings (BTC plus positions
  marked at the latest closes), taken from the BTC balance net of buys
  still waiting to fill.
- A sell's amount is computed from the decision step's close and capped
  at the position actually held when it fills, so a full exit always
  closes the position even if the price moved in between.
- Orders placed on the final step never fill, and everything left open
  at the end is force-sold at the last close with the fee applied.
- The score multiplies the final BTC by one minus the worst drawdown of
  the equity curve, and at least one filled trade is required to be
  eligible for a prize at all.

Those five facts shaped the whole design: size from equity (never from
the cash balance alone), track pending spends so two assets cannot
promise the same BTC twice, stop entering near the end of the window,
and treat drawdown as a first-class signal rather than an afterthought.

## The practice window's character

On the kit's development dataset (288 steps, 1–4 December 2026) Bitcoin
fell about 11% in dollar terms while all three tradable assets gained
against BTC itself: ether by roughly 9.5%, Solana by 7%, Raydium by 10%.
So the window rewarded being long the altcoins against BTC, but the path
was choppy: 15-minute volatility ran at 0.3–0.45% per step, which is
exactly the regime where naive trend systems churn themselves to death
on fees. The house momentum baseline proved the point, finishing the
window at a 0.6209 score after 440 trades and 0.23 BTC paid in fees.

## Variant sweep (all scores from the kit's grade-local)

- Plain trend rules, exits on the first trend-break reading: 0.8873.
- Exits only on the slow-average cross: 0.8755 — too slow, gave back more.
- Larger first entries (50% of equity): 0.8675 — drawdown ate the gains.
- Earlier entries (looser momentum gate, shorter warmup): 0.8629.
- Looser brake and stop (9% / 7%): 0.8784 — the discipline was earning.
- Exit confirmation of 2 break readings plus an 8-step re-entry
  cooldown: 0.9446. The whipsaw diagnosis was right.
- Confirmation of 3 readings, cooldown 8: 0.9628.
- Confirmation of 2, cooldown stretched to 12: 0.9276 — too much rest.
- Confirmation of 3 with 35% entries: 0.9741.
- Confirmation of 4 readings, cooldown 8: 0.9969 — the shipped setting
  (final equity 1.0330 BTC, worst drawdown 3.49%, 33 trades).
- Confirmation of 5 readings: 0.9922 — past the peak; exits start to lag.

## Why I stopped tuning there

The last three probes moved the score by less than the differences
between adjacent settings, which is the signature of fitting the window
rather than the market. The shipped parameters are round, structural
choices — confirm a break for one hour before acting on it, rest an
asset for two hours after leaving it — and the graded final window is a
different three days of market that nobody has seen. A setting that only
wins on the practice tape is a liability; a mechanism that removes a
real cost (fee churn from whipsaw exits) travels. The brake, the hard
stop and the internal ledger replica were never tuned at all: they are
there so that the bad windows stay survivable, which the score's
drawdown factor rewards directly.
