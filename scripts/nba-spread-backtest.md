# NBA spread replay through December 18, 2026

Research only. Keep production and BUY logic unchanged. The challenger
predicts margins more accurately but loses more at actual closing prices.

| Book selection | Games | Original MAE | Challenger MAE | Close MAE | Original ATS and ROI | Challenger ATS and ROI |
|---|---:|---:|---:|---:|---:|---:|
| DraftKings | 1321 | 11.82 | 11.55 | 10.98 | 669–652, −3.40% | 658–663, −4.99% |
| ESPN BET | 235 | 10.30 | 10.29 | 9.91 | 122–113, −0.99% | 122–113, −1.12% |
| DraftKings first, ESPN BET fills gaps | 1509 | 11.65 | 11.41 | 10.85 | 762–747, −3.68% | 754–755, −4.71% |

The primary test used DraftKings. The supplemental combined comparison uses
188 additional ESPN BET closes and retains DraftKings for all 47 overlaps.
No shopping for a better line. The combined margin error difference was
−0.24 points (approximate paired 95% interval −0.39 to −0.09, resampling
slate dates 5,000 times, ignoring dependence across dates). The challenger
lost 71.13 units vs 55.49 for the original. Requiring at least three points
of disagreement left 339–359 and −7.40% ROI. The challenger's combined
book ROI was −6.75% in 2025–26 and +2.09% in partial 2026–27.
Neither season nor gap breakdown is a basis for promoting a model.

## Design

NBA regular-season 002 games with reciprocal home/away team logs. Use only
earlier slate dates in that season and require four games each in 21 days.
The baseline reproduces the 21-day rating differential plus two points on
this history. The challenger combines 21- and 63-day ratings with indicators
for back-to-backs, two games in three days and three or more days since
last playing. No prices, injury reports or postgame lineup data in features.
Fit least squares on 3,499 games in 2021–22 through 2023–24. Choose the
lowest mean absolute margin error among four variants on 1,163 games in
2024–25 (10.98 vs original 11.36). Freeze rounded coefficients before
testing. No re-selection on test seasons.

Join by game ID and both team IDs. Take home if predicted home margin
plus signed home handicap is positive, away if negative, skip zero.
Risk one unit per game at the selected side's American closing odds.
Return stakes on pushes, count them in turnover. Compare the negative
home handicap to the final margin including overtime for market MAE.
This is a retrospective replay of archived finals and ESPN closing fields,
not an execution log. Corrections, availability at closing time and
differences from the live scoreboard feed may affect results.

## Reproduce from repository root

Use Node 24 and Python with duckdb and numpy installed.
[Archive and definitions](https://github.com/llimllib/nba_data).
Season years are ending years. Partitions may be updated.

```bash
set -e
d=$(mktemp -d)
url=https://basketball-data.billmill.org/nba
for year in {2022..2027}; do
  curl -fsSL "$url/espn/betting_lines/season=$year/data.parquet" -o "$d/betting_lines$year.parquet"
  curl -fsSL "$url/stats/team_game_logs/season=$year/data.parquet" -o "$d/team_game_logs$year.parquet"
done
for book in 100 58; do
  python scripts/nba-spread-input.py "$d" "$book" > "$d/in$book.json"
  node scripts/nba-spread-replay.mjs "$d/in$book.json" > "$d/f$book.json"
  node scripts/nba-spread-grade.mjs "$d/f$book.json"
done
python scripts/nba-spread-fit.py "$d/f100.json"
node scripts/nba-spread-grade.mjs "$d/f100.json" "$d/f58.json"
node --test tests/node/nba-spread.test.mjs
```

Input SHA-256 hashes at replay

```text
team_game_logs2022.parquet ebfe309962d4d6c31550b25f4d2816d341946f8c2d6e58246faad237ba63f99c
betting_lines2022.parquet d9f3b1d504be7c26304dd032629c6a6af1d35404e140703e2c45c31000dd5fa2
team_game_logs2023.parquet bd3b4a9f745249c970970beffd27813ce2ed7e235a9df20228fde042535a6c43
betting_lines2023.parquet 288c4da9808ee88b96d7768d384e12766159e841c39ad97aaf0851d824210f1c
team_game_logs2024.parquet 25abfb7b0d94034193c7d848515ff8b70346e7fe07cf26694ca4936bc4b332c6
betting_lines2024.parquet 22b112514c4ac6e1ce83362eeb074e9e9fbcd77f51409c49150e18c5daddc1a5
team_game_logs2025.parquet eb3d357ecf0914211c3d62bfd56a020fd61c4853efa925949a4ad9cf0b570397
betting_lines2025.parquet 87906a07bc4e6640b5f33b040c7aac6d0b9945f356d753c12b39c3217ec10ea6
team_game_logs2026.parquet 78cb539ad03d9facac58837f0d1938e734fcd62b35d6e5f86206a570c645b2e3
betting_lines2026.parquet 6e511a2f5d3bf65463d3e2e74bf74335d05d07e74c3e542cc6951fc686659297
team_game_logs2027.parquet e530bc712b3c9b323f65246ae0e2b8e8bd79b029b37db311f1b9239db6cd2611
betting_lines2027.parquet 7a5d6d3d05784417dfaa4dcc9b8db83c249df8b2dd637f5e31e7f5018e4ee51a
```
