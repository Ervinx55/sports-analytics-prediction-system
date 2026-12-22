# NBA market-anchored prop replay

Research only. Keep the existing production gate. Neither anchored variant beat the de-vigged market on the daily replay. Better Brier scores than the raw projections did not translate to better ROI.

## Method

Normalize the two implied probabilities on a single DraftKings line. Use that fair logit as a fixed offset. Learn a ridge-penalized correction to it using the disagreement between the original player projection and market, with separate slopes for points, assists and rebounds. The defense term uses opponent defensive rating, not position-specific defense. Rotation uses projected minutes relative to recent mean minutes plus an interaction for uncertain availability, low minutes or small samples. The regularization penalties are 10 for pooled disagreement and 30 for the remaining coefficients. The fit can discount or reverse an unreliable projection signal.

The projection variant uses one pooled slope. byMarket adds stat-specific corrections. defense and rotation add each respective group to byMarket. full includes both groups and optional matched sharp consensus and injury usage changes. There were no usable multi-book sharp or teammate usage inputs in this archive, so their coefficients remained zero. Missing context contributes no adjustment. The optional sharp input needs at least two distinct books. The optional usage field is a verified change in over probability for the same player and line. These inputs are unit tested only.

## Sample and comparison

Use the SQL export with each model hash from scripts/research/nba-prop-anchor.mjs. Save the rows array privately. The export fixes the observed Nov 11–28 UTC tip window and selects one recorded side per game, player and market. Latest pregame issue wins with ties broken by the original margin above break-even. The comparison rescores this same side at its actual archived price. It does not search alternative sides, props or books. All evaluation rows were originally PASS. Official approvals, wager fills and the ability to trade at the quote were not tested.

Require a matched settled result, positive minutes played, two valid prices no more than 60 seconds apart, a pregame issuance with quotes and forecast no more than 10 minutes old, a half-point line and a valid de-vigged probability. This conditions the analysis on available graded outcomes. Missing position-specific context and missing outcomes limit generalization.

Train at midnight UTC on each issuance date starting Nov 15. Require both tip and result retrieval before that cutoff. The secondary, overlapping fixed evaluation trains once at Nov 21 00:00 UTC. Both periods have been examined previously. The original archived model remains frozen. Results for the two input models overlap and must not be summed.

WATCH requires a probability at least three percentage points above the market and higher than the offered price's break-even threshold. Secondary watches clear only break-even. Simulate one unit risked per primary qualifier. The supplied output includes game-clustered approximate 95% intervals for Brier differences against the market, not confidence intervals for returns.

## Daily results across 66 games

| Input | Eligible | Raw Brier | Market Brier | Full Brier | Raw picks and ROI | Full picks and ROI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 1,880 | .262813 | .247354 | .248052 | 1,359 at −7.28% | 37 at −44.81% |
| Minutes | 1,875 | .261146 | .247284 | .248019 | 1,342 at −7.46% | 46 at −30.25% |

Lower Brier is better. Anchored loss totals fell to 16.58 and 13.91 units because the model selected much less often. Nov 15 UTC accounted for 36 of 37 and 39 of 46 selections. The fixed evaluation on 594 rows and 24 games per input yielded zero baseline selections and one winning minutes selection. This provides insufficient evidence for promotion.

## Reproduction

```sh
node --test tests/node/nba-prop-anchor.test.mjs
node scripts/research/nba-prop-anchor.mjs baseline /tmp/baseline.json
node scripts/research/nba-prop-anchor.mjs minutes /tmp/minutes.json
```

See nba-prop-anchor-2026-12-20.json for full component comparisons, daily counts, market splits, training sizes and coefficients.
