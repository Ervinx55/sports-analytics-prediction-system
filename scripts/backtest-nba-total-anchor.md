# NBA pregame totals research · December 19, 2026

The baseline fits team effects over the previous 21 calendar days. The candidate assigns 85% to the paired DraftKings total and 15% to the baseline. The weight is a research choice. No target score or same-day final enters the forecast. The shadow estimate is separate from the independent forecast and cannot issue a BUY.

## Replay

Run `node scripts/backtest-nba-total-anchor.mjs /path/to/input.json`. The private input contains `games` (NBA schedule, October 20 through December 19, ISO UTC startsAt, home and away abbreviations, numeric homeScore and awayScore, completed flag) and `quotes` (concatenated four-day batches from nba-total-quotes.sql beginning November 18 through December 19). Use final scores including overtime and one row per game. The archive identifies each game by schedule, then selects the last board fetched 5–30 minutes before scheduled tip. Match teams and exact tip, require two prices at one line and pregame state. Historical scores are a retrospective reconstruction, without individual score publication timestamps.

204 of 205 games matched. Lakers at Minnesota on December 16 was missing. No substitution with later prices.

| Sample | Games | Original MAE | Candidate MAE | Line MAE |
|---|---:|---:|---:|---:|
| All | 204 | 14.82 | 13.94 | 13.90 |
| December | 111 | 13.73 | 13.33 | 13.35 |

Flat one-unit risk on every lean at archived prices returned −28.51 units (92 wins and 112 losses). A convex blend with one market line shrinks the distance while preserving direction. It cannot improve side selection alone. At two points of candidate disagreement, four qualified, going 2–2 for −0.18 units. Do not promote.

## Collection

The nba-sharp-collect worker requests the protected NBA board with the three sharp and five comparison books. A five-minute cron checks the spread worker's upcoming tips. It only dispatches in the 85-to-5-minute window and respects provider cooldowns. The one-use ticket expires after 60 seconds. Look at `select captured_at,payload-'rows' from nba_shadow.quote_runs order by id desc limit 10` for counts and failures. Sharp movement still needs two independently timed, usable Pinnacle observations. No retail price fills a sharp gap. No backfill into previous signals.

December 19 probe used SharpAPI. SportsGameOdds reported an inactive key. Restore the existing subscription/key in the board provider configuration and verify nonzero counts for each book before claiming coverage. The Odds API reserve remains in force.
