# NFL pregame weather test

The change reduced receiving yardage error by 0.35 yards on the 260 affected 2025 projections. Keep the weights experimental. The 2024 estimate is less precise and the passing samples are small.

| Season | Yardage | Group | Games | Player-games | Current MAE | Revised MAE | 95% interval for reduction |
|---|---|---|---:|---:|---:|---:|---:|
| 2024 | Receiving | All | 144 | 1,576 | 22.165 | 22.138 | −0.004 to 0.056 |
| 2024 | Receiving | Adjusted | 54 | 267 | 22.038 | 21.882 | −0.024 to 0.306 |
| 2024 | Receiving | Hold | 10 | 117 | 20.929 | 20.849 | −0.319 to 0.382 |
| 2025 | Receiving | All | 142 | 1,546 | 20.688 | 20.628 | 0.025 to 0.100 |
| 2025 | Receiving | Adjusted | 54 | 260 | 22.522 | 22.168 | 0.178 to 0.520 |
| 2025 | Receiving | Hold | 13 | 140 | 19.975 | 19.458 | 0.246 to 0.798 |
| 2024 | Passing | All | 144 | 271 | 70.036 | 70.002 | −0.026 to 0.099 |
| 2024 | Passing | Adjusted | 13 | 26 | 77.281 | 76.930 | −0.302 to 0.979 |
| 2025 | Passing | All | 140 | 263 | 68.133 | 68.086 | −0.040 to 0.134 |
| 2025 | Passing | Adjusted | 15 | 29 | 75.442 | 75.015 | −0.386 to 1.218 |

MAE is mean absolute error in yards. Group rows overlap. Intervals use 5,000 bootstrap draws of whole games. Small groups, especially holds, provide limited evidence.

## Method

Use nflverse regular-season home games at outdoor stadiums from week four, excluding neutral venues. Both arms use the same game lines, prior team and player stats, opponent snapshots and anchored projection code. The comparison isolates the new weather factor. Prior wind penalties remain in both arms. Include recorded WR, TE, RB and FB appearances averaging at least two targets and QB appearances averaging at least 15 attempts across the latest three or four same-team games that season. Require a prior matching player ID. Players absent from weekly stats are outside the sample. Role quality grades, injuries, prop prices and exact pregame availability are outside this evaluation.

Use [Open-Meteo Previous Runs](https://open-meteo.com/en/docs/previous-runs-api) forecasts at 24-hour lead for each of four hourly values, starting at the nearest UTC hour to kickoff. A wet hour has at least 0.2 mm precipitation, including snow equivalent. Two consecutive wet hours reduce unblended pass and receiving yardage efficiency by 3%. A receiver with at least 10 historical targets averaging 12 or more air yards loses another 2% when gusts exceed 20 mph. Wind over 20 mph or any wet hour with peak gusts over 20 mph triggers a 3% reduction and a hold on passing and receiving overs. Percentages add before the existing blend. Missing outdoor weather holds overs without inventing a penalty. Indoor games are exempt. Review rushing and totals separately.

Closing game lines can differ from early prices. This test measures forecast errors only. The archive cannot reproduce the exact four pregame checks, live prices, hit rates or profitability. The existing weather-free backtest remains separate.

## Reproduce with Node 24

Run from the repository root with a fresh writable data directory. Downloaded inputs can change as providers revise their files.

```sh
node scripts/nfl/weather-archive.mjs /tmp/nfl-weather-data
node scripts/nfl/compare-weather.mjs /tmp/nfl-weather-data
```

## Operations

Vercel ticks every five minutes during NFL windows. The cron user agent selects the weather handler on /api/nflmodel. Set CRON_SECRET to enforce bearer authentication. The existing Supabase provider cache requires a server-side key. Each scheduled kickoff gets a distinct record per checkpoint. A missed or incomplete check can retry within ten minutes of its target. Verify the first live run in Vercel and inspect the due, complete and errors counts. The schedule job never requests sportsbook lines. Active NFL research pages refresh the current market scope at checkpoints, which can use provider quota.
