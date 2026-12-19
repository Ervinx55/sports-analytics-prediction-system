# NBA opening spread and Pinnacle movement replay

Research only. Keep automated decisions unchanged. All evaluations use 2026–27
through December 18. The earlier 1,162 games from 2025–26 are for fitting only.
The evaluation season has been examined during earlier research and needs
prospective replication.

| Forecast | Games | Mean absolute error | Record vs close | ROI |
|---|---:|---:|---:|---:|
| Independent #177 | 347 | 10.995 | 184–163 | +0.84% |
| Opener plus independent | 347 | 10.690 | 185–162 | +1.44% |
| Add Pinnacle where available | 347 | 10.630 | 186–161 | +1.94% |
| Closing spread | 347 | 10.733 | — | — |
| Opener plus independent, paired sample | 125 | 9.773 | 67–58 | +1.64% |
| Add Pinnacle, paired sample | 125 | 9.605 | 68–57 | +3.02% |

One unit risk per game returned +6.73 units using the selected side's archived
DraftKings closing price. The approximate 95% ROI interval is −7.51% to +11.59%.
The difference in forecast error versus the close is −0.104 points, interval
−0.302 to +0.089. Both intervals use 5,000 resamples of whole slate dates,
ignoring dependence across days. Neither establishes a reliable edge.

## Method

1. Match each opener by NBA game, teams and the previously selected book.
   Fit a convex least-squares blend of the opening home margin (negative
   home handicap) and the independent #177 projection against final margins
   in 2025–26. Freeze the independent weight at 0.285902. No closing prices
   or later scores enter the coefficients.
2. Use the [same pregame inputs](nba-context-backtest.md) for the projection.
   Take the first and last valid paired Pinnacle spreads in the 24 hours
   preceding scheduled start, stopping five minutes before tip. Require
   scheduled timestamp and team agreement, available opposite handicaps,
   two American prices, updates no more than two minutes apart and at most
   ten minutes old at capture. Require observations at least 30 minutes apart
   and the last updates within ten minutes of the cutoff.
3. Add first minus last Pinnacle home handicap to the opening home margin
   before blending. This assumes a one-for-one transfer of observed movement.
   The first snapshot is not necessarily Pinnacle's opener. The archive has
   no publication time for the retail opener. The two intervals can overlap
   imperfectly. No coefficients were fitted to the sparse Pinnacle history.
4. Qualifying Pinnacle coverage spans November 18 through December 8, 2026.
   Of 125 paired games, 105 had movement and 20 were flat. In the remaining
   222 games use the opening blend alone. Movement changed 23 selections,
   12 to wins and 11 to losses.
5. Grade the model's preferred side against the later closing handicap and
   prices using the [existing conventions](nba-spread-backtest.md). Closing
   odds determine the hypothetical bet and settlement, never the projection.
   This comparison does not show a fill at the forecast cutoff or measure
   closing line value of a wager placed then.

## Reproduce

Run the context replay first. Retain its temporary directory and run the
read-only nba-anchor-snapshots.sql on the project's archive. Bind consecutive
two-day UTC tip windows from November 17 to December 11, 2026 (exclusive).
Save the 264 rows together as a single private JSON array in $d/pin.json.
Keep timestamps in UTC. Raw book data is excluded from the repository.

```bash
set -e
python scripts/nba-anchor-input.py "$d" "$d/enriched.json" "$d/f58.json" "$d/rotation.json" > "$d/anchor.json"
node scripts/nba-anchor-fit.mjs "$d/anchor.json"
node scripts/nba-anchor-grade.mjs "$d/anchor.json" "$d/pin.json"
node --test tests/node/nba-spread*.test.mjs
```
