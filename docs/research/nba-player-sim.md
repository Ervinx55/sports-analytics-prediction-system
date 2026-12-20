# NBA player simulation research

This experiment leaves live decisions unchanged. Conditional on participation, 5,000 seeded draws generate points, rebounds and assists per player context. Each draw shares pace, minutes and blowout assumptions across the three stats. Players are simulated independently, so this is unsuitable for joint parlay probabilities.

## Inputs and assumptions

Use a team's last 12 regular-season games starting at least eight hours before the quote decision, with both team boxes available. Require five team games and four positive-minute appearances for the named player on the same team. Normalize names, resolve four provider aliases and require a unique prior player, game, team and opponent match at the scheduled tip. The eight-hour lag is a historical availability proxy. The source archive can include later corrections.

- Use the archived projected minutes or recent average, with bounded recent minutes variability. Simulate pace around the two teams' recent pace. Estimate blowouts from home court and recent margins with a 13-point noise scale and an 18-point threshold. A blowout cuts four minutes for high-minute players and adds two for reserves.
- Use the latest timestamped team injury report within 24 hours before issue. Redistribute part of confirmed-out teammates' last six team games of minutes and possession usage, capped at four minutes and a 16% rate uplift. Missing reports give zero adjustment. The coefficients are research assumptions and do not enforce a complete rotation.
- Simulate attempts from possession rates, then three-point share, two-point makes, three-point makes and paired free throws. Shooting rates use fixed shrinkage and an opponent field goal adjustment.
- Estimate potential assists from recorded assists and team shooting. Estimate rebound chances from historical rebounds and on-court missed-shot exposure with an assumed 60% conversion. These are proxies rather than measured tracking stats.
- No price enters the draws. Compare probabilities against paired DraftKings prices from the same archived decision. Require a model advantage of at least three percentage points over de-vigged probability and positive value at the actual price. Simulate one unit risk per selection. No automatic promotion.

## Evaluation

The read-only export selects one pregame record per player, game and market for each original model. It prioritizes the latest decision then the old model's edge. Reject price pairs more than 60 seconds apart, stale data, unmatched histories and missing final boxes. All retained source records were PASS. Use the target game's player box only after scoring. Grade each paired comparison against the same box. The feed sensitivity run uses the original provider outcomes instead. The bothSides run also lets the simulator select the opposite price, on the same archived line.

The primary sample starts Nov 15 UTC with tips through Nov 28, 2026. The later check uses issuances from Nov 21 and overlaps the first sample. These are previously studied games and do not constitute a fresh prospective validation. The baseline and minutes samples overlap, so do not add them.

| Comparator | Scored props | Raw Brier | Simulation Brier | Fair Brier | Raw ROI | Simulation ROI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 1,871 | .26316 | .26066 | .24730 | −7.44% | −4.88% |
| Minutes | 1,868 | .26151 | .26051 | .24723 | −7.54% | −6.00% |

Lower Brier is better. The model lost money on each market in both primary comparisons. On 589 later props it trailed both raw comparators in forecast error and ROI. No production change recommended. See nba-player-sim-2026-12-20.json for coverage, price selection, market breakdown and the alternate grading check.

## Reproduction

Run scripts/research/nba-player-sim.sql privately for each model hash from the runner. Replace MODEL_HASH and save the rows array to a private JSON file. The DuckDB Python package is used only for the offline conversion. Do not commit raw exports.

```sh
for dataset in schedule player_seasons team_game_logs player_game_logs injury_report
do
  curl -fsSL "https://basketball-data.billmill.org/nba/stats/$dataset/season=2027/data.parquet" -o "/tmp/$dataset.pq"
done
python scripts/research/export-player-context.py /tmp > /tmp/context.json
node scripts/research/nba-player-sim.mjs baseline /tmp/baseline.json /tmp/context.json
node scripts/research/nba-player-sim.mjs minutes /tmp/minutes.json /tmp/context.json
node --test tests/node/nba-player-sim.test.mjs
```

The public partitions update over time. SHA-256 of the five input files used here follows.

```
defaa9efe5d3320a0f001af60b89bc46428a2822ce022eb2772df39dab19fffa  injury_report.pq
09967b06e292683379e3eac4badc757d2417a40afc8a95454266e698a4c6b5e8  player_game_logs.pq
79010d239f248661bc535eb246cd45a09a174a2c45f89103f938b0a5ae5073f6  player_seasons.pq
d5b52523952f6b8595d74828a2b7f260e89a82362ed6aa53fe74e1f9276514aa  schedule.pq
041984802d6c30ea72d5caed33a397d3c84ae4cbaf259628391254091ee7cc02  team_game_logs.pq
```
