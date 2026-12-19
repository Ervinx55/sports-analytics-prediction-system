# NBA spread replay with pregame availability

Research only. Through December 18, 2026, the most accurate margin forecast still
trailed the close (10.85 points of mean absolute error). Every model lost at the
archived prices. Do not use these results to activate BUY signals.

| Model | Mean absolute error | Against spread | ROI |
|---|---:|---:|---:|
| Original | 11.65 | 762–747 | −3.68% |
| Schedule | 11.41 | 754–755 | −4.71% |
| Schedule and rotations | 11.36 | 760–749 | −3.99% |
| Schedule, rotations and availability | 11.25 | 757–752 | −4.40% |

All 1,509 games use the same grading as [the schedule replay](nba-spread-backtest.md).
DraftKings supplied 1,321 closes and ESPN BET filled 188 gaps. The combined
model lost 66.44 units risking one per game. At three or more points of
disagreement it went 272–285 (−7.03%). The 2025–26 season returned −6.31%
on 1,162 games and partial 2026–27 returned +1.98% on 347 games. The paired
change in absolute error versus schedule averaged −0.159 points (approximate
95% interval −0.265 to −0.056 by resampling slate dates). This interval is
for margin error only. These seasons have already been used to evaluate the
schedule model, so require a fresh prospective test before deployment.

## Inputs and controls

Use the latest archived NBA report strictly before scheduled start and no
older than four hours. Require rows for both teams from the same edition.
Keep the schedule margin for both variants when inputs are unusable (18 games).
On the other 1,491 games the combined model went 750–741 and returned −4.14%.
The report includes rest and other absences. Unlisted players retain their
recent role. A report with at least one row cannot guarantee roster completeness.
The archive resolves player IDs retrospectively. No target-game minutes,
lineup, status from final boxes, or closing line enters the forecast.

For each team, use up to 63 prior calendar days of same-season player logs.
Normalize overtime minutes. Compare the 63-day average mix to the five most
recent games weighted by 0.75 per game. Allocate 240 minutes, capped at 40
per player. Explicitly listed players with at least three appearances can
recover their minutes per appearance. Apply role weights 0, .15, .5, .9 and
1 for out, doubtful, questionable, probable and available. These are fixed
assumptions, not calibrated probabilities. Trades and minutes restrictions
may be missed. Players without previous minutes for a team have no projection.

Value each shift in minutes by shrunk Game Score per minute and team-relative
plus/minus. Fit home minus away differences to schedule residuals using 3,450
eligible games from 2021–22 through 2023–24. Validation on 1,156 games in
2024–25 yielded 10.963, 10.879 and 10.727 points of error for schedule,
rotations and combined respectively. Freeze the two regressions before replay.

## Reproduce

Run the schedule replay first and keep its temporary directory in $d.
Use [NBA data archive partitions](https://github.com/llimllib/nba_data/blob/main/docs/DATA_DICTIONARY.md).

```bash
set -e
for year in {2022..2027}; do
  for t in schedule injury_report player_game_logs; do
    curl -fsSL "https://basketball-data.billmill.org/nba/stats/$t/season=$year/data.parquet" -o "$d/$t$year.parquet"
  done
done
python scripts/nba-rotation-input.py "$d" > "$d/rotation.json"
node scripts/nba-rotation-replay.mjs "$d/rotation.json" "$d/f100.json" > "$d/candidate.json"
python scripts/nba-rotation-fit.py "$d/candidate.json"
node scripts/nba-rotation-grade.mjs "$d/candidate.json" "$d/f58.json"
node --test tests/node/nba-spread*.test.mjs
```

Additional SHA-256 hashes

```text
schedule2022.parquet 4c488653b3be47252e5a1e7d2b8787928bb49604bc2eefb2ed9671483c9730eb
injury_report2022.parquet 23cd501d24486962abb8f60c16de02e2df624b2f031098755cfb053934be9824
player_game_logs2022.parquet 6cea151853bbd901b84ddff93100eb571c6f8ca73d7124bcf0d127d6a06deb0e
schedule2023.parquet 4231cadf223096b101f953c2d5fd49539a706af492c067648e8a21b896ec7b71
injury_report2023.parquet 20e4af785250f3900b7f4bd9576be3fdad87de77b1e7fad02196f726a217430b
player_game_logs2023.parquet 5f378f06b35f36bf2aa928d2fb77c4d14ed87a4f43161f43b4e4de30c601638e
schedule2024.parquet 5dc2a68455d7de26e72f4a6917edb8f6110fb90fa7dc72c316a91cd33c3796c1
injury_report2024.parquet 6a5adc88b5d3fe2cbe89f0e5233e81efe66bbb70d9834f30fd99823d4686f7db
player_game_logs2024.parquet 73ad4a13099b63e3ba4d3bc3d8b2da0b400aea556b265af5004fc1a17452e851
schedule2025.parquet c45aad8cd05b807f8a788f072f5ed355799846f5a5f275ab982ed23c839eb5c6
injury_report2025.parquet 8ed46aa22ca432ac63cbca2ae47ea86bfc515f98d69311c0330bbfe0f29b8428
player_game_logs2025.parquet e974d0e94025b1bbb00af90441f943938230122304c9677c850dc134cff1d3bb
schedule2026.parquet e1e69a838d2663ba1d4a303893aeff8d513beff7411ebd8199af8adf30130609
injury_report2026.parquet 51be2de52c60a6a5fcc7754c31679825c8bc0a330e6d70ee02add7fa36329949
player_game_logs2026.parquet df9cd24ad752c306a08ef2dbd7bd9160335db507b96efa9ce1650d951392f801
schedule2027.parquet fcc39d28f31fe64b0ce99e00cbed9e15a0e1a9368ddef9f9c0bb74dc54d8fd4b
injury_report2027.parquet 9d51cafc92653aaa9883fad4d8e66dc57f5506ea00e60b42c7f1ccf9f5975e7e
player_game_logs2027.parquet 14ee2dcee87f027da2153f016d585f2b63b8423c4399f31a14e95b9d7d05777e
```
