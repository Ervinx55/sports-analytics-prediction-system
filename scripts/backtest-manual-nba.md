# Manual NBA projection replay, December 19, 2026

Run `node scripts/backtest-manual-nba.mjs input.json` with a local snapshot. The first lines of the script describe the input arrays. Raw provider data and account archives are excluded from the repository. Replays with updated sources can differ.

## Sample

The replay uses ten selected ESPN player game logs for the 2026–27 regular season. Player IDs and position groups were 3975 G, 3112335 C, 3136193 G, 3936299 G, 3945274 G, 4065648 F, 4066457 G, 4278073 G, 4395628 F and 4431678 G. The source is the same ESPN game log endpoint as the manual model. This convenience sample favors high-minute players.

Test every logged appearance with 10–20 eligible prior appearances, using a 15-minute pregame cutoff and allowing six hours for prior games to finish. The replay uses retrospective final box scores. Corrections made later may be present. No DNP is treated as a zero. Market comparisons use the quote issue time instead. They require the same player, start, market and actual stat, a half line and a probability on both model variants. The selected DraftKings over quotes cover Jokić, Murray and Reaves in the observation/outcome archive before eligibility checks.

For defense, use archived BALLDONTLIE position totals from the NBA explanation snapshot, grouped by opponent, game and exact G, F or C designation. Exclude combined positions. Require at least 20 aggregate position minutes per game, a prior archive receipt, five opponent samples, 30 pooled samples over 45 days and an opponent observation within 14 days. Compare production per minute with the pooled rate. These broad positions approximate the live position splits. Historical FantasyPros snapshots were unavailable. Missing defense leaves minutes-only estimates intact.

## Results

There were 136 eligible player-games from November 8 through December 18 in US Central time. Minutes mean absolute error went from 2.748 to 2.653. Lower is better.

| Mean absolute error | Previous | Minutes only | Minutes and available defense |
|---|---:|---:|---:|
| Points | 6.091 | 6.146 | 6.092 |
| Rebounds | 2.198 | 2.215 | 2.218 |
| Assists | 1.956 | 1.946 | 1.951 |
| Threes | 1.443 | 1.443 | 1.436 |
| PRA | 7.047 | 7.129 | 7.057 |

Defense was available on 17 player-games. On that subset points error changed from 4.551 with minutes alone to 4.115 with defense. Rebounds and assists worsened. On 27 archived lines across nine player-games, Brier scores were 0.26508 previous, 0.26179 minutes only, 0.26112 with available defense and 0.24025 market. No claim of profitability, calibration or statistical significance is warranted.

## Separate injury checks

Use the official [NBA injury reports](https://official.nba.com/) with Eastern times below. The reports were manually matched to player and game. The script checks the policy and whether a game-log appearance exists. Absence alone cannot establish the reason.

| Date | Report ET | Player | Opponent | Status | Logged appearance |
|---|---|---|---|---|---|
| Nov 16 | 6:45 PM | Curry | NOP | Out | No |
| Nov 27 | 8:15 PM | Reaves | SAS | Available | Yes |
| Nov 30 | 5:45 PM | Murray | DET | Questionable | No |
| Dec 18 | 6:45 PM | Dončić | MIN | Questionable | Yes |
| Dec 18 | 6:45 PM | Curry | TOR | Available | Yes |

The return-minutes cap has only synthetic test coverage. No injury effect is included in historical error or Brier scores. Capture pregame status, exact position splits, prices, minutes and model outputs prospectively before considering betting approval.
