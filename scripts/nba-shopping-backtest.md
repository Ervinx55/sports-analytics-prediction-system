# NBA spread selection and execution replay

Research only. No new fit, BUY changes or wagers. The frozen [anchor](nba-anchor-backtest.md)
was already evaluated on these games. All filters below are exploratory and
need a new prospective sample. The 125 games cover 20 slate dates from
November 18 through December 8, 2026.

## Paired execution

Use the latest common archive snapshot between 15 and 5 minutes before
scheduled tip. Match teams and exact scheduled time. Require available
opposite spreads updated by capture time, at most ten minutes old at the
five-minute cutoff and within two minutes of one another. Some BetMGM
prices reached −550. To exclude heavily priced alternates, require both
sides between −125 and +125 in valid American odds for all books.
Require DraftKings and at least one other retail book. Compare DraftKings,
FanDuel, Caesars, BetMGM and Bovada. Actual access and fills are unverified.

Choose the side from the model versus the DraftKings handicap. Keep that
side fixed. Price-only maximizes payout at the identical spread. Points-first
maximizes handicap from the selected side's perspective and then payout.
Risk one unit per game, with pushes refunded and counted in turnover.

| Execution | Record | Units | ROI |
|---|---:|---:|---:|
| DraftKings | 71–54 | +9.56 | +7.65% |
| Price-only | 71–54 | +11.15 | +8.92% |
| Points-first | 71–54 | +10.21 | +8.17% |

Price-only improved 83 prices. Points-first improved the handicap 27 times.
It averaged 0.176 points better than the subsequent DraftKings close.
The approximate 95% points-first ROI interval was −10.63% to +27.86%
(5,000 whole-date resamples, ignoring dependence across days).
The same 125 games graded at the later close in #178 went 68–57. That
comparison changes the selection line and the time of execution.

## Minimum model disagreement

Filter by absolute projected margin plus signed home handicap, taking the
absolute value after addition. Thresholds are nested. The primary test
applies the filter at DraftKings before shopping. A sensitivity run filters
on the shopped offer instead. Closing-line diagnostics cover 347 games
through December 18 and cannot be used for selection five minutes before tip.

| Minimum points | Points-first after DK filter | ROI | Filter on offered line | Closing benchmark |
|---:|---:|---:|---:|---:|
| 0 | 71–54 | +8.17% | 71–54 | 186–161 |
| 1 | 31–24 | +7.37% | 36–31 | 101–78 |
| 2 | 9–8 | +0.80% | 10–8 | 46–36 |
| 3 | 6–2 | +43.75% | 7–2 | 24–13 |
| 4 | 4–2 | +29.59% | 4–2 | 15–5 |
| 5 | 3–0 | +94.10% | 3–1 | 11–2 |

## Reference checks

Pinnacle was the only sharp reference available. Multi-book agreement
requires at least two distinct references among Pinnacle, Circa and
BookMaker EU. Zero games qualified. Missing agreement stays unknown.

- Pinnacle's home spread shortening favors home and lengthening favors away.
  With points-first execution, movement toward the selection went 33–16
  (+28.54%), opposite 25–31 (−14.95%), flat 13–7 (+22.98%).
  Matching movement went 19–10 and 14–6 in chronological ten-date halves.
- The anchor already uses Pinnacle. Removing movement from the forecast
  before testing agreement gave 20–6 aligned and 35–44 opposed. These
  are overlapping exploratory comparisons, not independent validation.
- A better selected-side handicap at DraftKings than Pinnacle is directional
  support. At equal lines require Pinnacle no-vig probability above 50%.
  This is a direction test, not a claim of positive expected value.
  Support went 46–32, opposition 23–20 and neutral 2–2. Requiring both
  support and aligned movement gave 20–9. With a one-point minimum this
  fell to 9–6.

## Reproduction

Run the prior anchor replay. Bind UTC tip windows to the read-only
nba-shopping-snapshots.sql query from November 17 through December 11
exclusive. Concatenate rows into a private JSON array without duplicating
windows. Save as $d/shops.json. Raw data stays outside GitHub.

```bash
node scripts/nba-shopping-grade.mjs "$d/anchor.json" "$d/pin.json" "$d/shops.json"
node --test tests/node/nba-spread*.test.mjs
```
