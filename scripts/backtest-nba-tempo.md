# NBA game forecast replay · December 19, 2026

Run `node scripts/backtest-nba-tempo.mjs export.json` with the private export. Raw boxes and provider archives are excluded from Git. Use an object with two arrays.

- `games` contains eventId, startsAt, observedAt, home, away, homeScore, awayScore, completed and teams. Each team contains team, points, poss and players. Each player contains name, minutes and points. Use canonical three-letter codes.
- `reports` contains publishedAt, url and rows in the official injury parser format. Each row carries gameDate, gameTime, matchup, team, player, status and submission.

## Data and coverage

Selected the earliest observed summary per game ID in nba_prop_summaries_v1 with team data. Reconciled 231 of 283 games to archived ESPN scoreboard finals on exact tip time, both clubs and scores. The ESPN archive available for matching starts October 27. Used player names normalized from provider IDs and omitted zero minutes. Historical possessions come from the team archive. Live possessions use ESPN player FGA + 0.44 FTA − offensive rebounds + turnovers. These sources can differ.

Replayed at 15 minutes before tip with only earlier finals observed by that cutoff, up to 21 days. Compared both versions on the same available history, which may be incomplete, especially early in the replay. The actual dashboard can withhold a forecast when any scoreboard date fails. Outcomes and team identities were reconciled retrospectively. This is a reconstruction, not a record of live forecasts.

137 games on November 9–29 Eastern time qualified for the pace and minutes comparison. Read 80 archived official NBA report PDFs for those dates, initially 6:45 and 8:45 PM ET plus earlier or later editions for uncovered tip times. Selected the most recent collected edition published strictly before cutoff within 90 minutes, matching game date, time, matchup and team. Report publication time approximates availability. Actual receipt times were not archived. PDF text extraction, suffixes, name differences and later corrections can leave unmatched cases. Required both teams to have submitted rows. Never inferred an absence from a final box score. 128 games qualified and 120 included at least one matched Out among recent players.

## Mean absolute error in points

| Version on the same 128 games | Margin | Total |
|---|---:|---:|
| Original | 11.626 | 15.630 |
| Pace and efficiency blend | 11.635 | 15.396 |
| Plus projected minutes | 11.664 | 15.423 |
| Plus confirmed outs | 11.737 | 15.261 |

Across all 137 games, the original margin and total errors were 11.274 and 15.748. The rotation version without injury reports produced 11.337 and 15.524.

The candidate uses four to five recent games. It blends 35% of a pace and efficiency estimate with 65% of the original forecast. It redistributes 240 regulation minutes with a 40-minute cap and shrinks scoring rates toward 0.47 points per minute. Half of the estimated scoring change is applied, capped at six points per team. These are heuristic settings. Players outside the sample, returning players without recent minutes and individual defensive impact are not modeled. Questionable and doubtful players remain conditional on playing.

Resampling 20 game dates 5,000 times gave descriptive 95% intervals for adjusted minus original mean error of −0.249 to +0.504 for margins and −0.936 to +0.230 for totals. Adjacent dates share history. Neither improvement is established. There were no closing odds, against-the-spread results or returns in this evaluation. Keep automatic decisions disabled.
