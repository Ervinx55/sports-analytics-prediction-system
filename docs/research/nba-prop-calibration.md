# NBA prop calibration and weighted review

Keep the candidate in research. Both models reduced forecast error but the combined rule lost more per unit risked. All graded records in both holdouts were originally PASS. Production placed no bets through this experiment.

## Replay

Use the read-only query in `scripts/research/nba-prop-calibration.sql` with each model hash from the runner. Export the rows field as an array to a private temporary file. Do not commit source records.

```sh
node scripts/research/nba-prop-calibration.mjs baseline /tmp/baseline.json
node scripts/research/nba-prop-calibration.mjs minutes /tmp/minutes.json
node --test tests/node/nba-prop-calibration.test.mjs
```

The attached aggregate JSON includes coefficients, sample sizes, scores, and model hashes. The query freezes the observed November window for this report. For future runs advance the dates and use a fresh holdout.

Use the last nonexpired pregame record for each archived identity. Require an event, player and start match to a settled positive-minute result. Rank one side per game/player/stat by latest decision, then largest original model advantage over break-even. Both variants rescore that side at the same price. Quotes need two prices that agree with the de-vigged probability. Forecast and quote timestamps must be within ten minutes at issue. Exclude inactive players, pushes and missing outcomes. This measures selection among archived records and cannot measure feed coverage, newly flipped sides, actual fills or book-specific void policies.

The fixed test trains on labels retrieved before Nov 21 00:00 UTC and evaluates decisions issued from that time. Each model excludes 173 records across the boundary. The overlapping expanding-window check refits at 00:00 UTC on each decision date from Nov 15. These historical periods have already been explored, so a fresh prospective sample is still needed. The models share games and should not be pooled.

## Candidate

Fit a regularized logistic mapping from the original log odds to observed frequency. Keep the slope nonnegative. Discount the difference between this estimate and the de-vigged DraftKings probability using predeclared sensitivity factors for projected minutes, availability and quote freshness. Optional role and defensive uncertainty inputs are neutral in this replay because the archive lacks the flags. Weights are assumptions. Missing confirmation cannot confer approval.

For each variant a primary WATCH needs positive value versus the offered price and at least three percentage points above fair. Positive value below that threshold is SECONDARY_WATCH. All other eligible sides are AVOID. These are hypothetical research labels only. Existing model approvals and other live safety checks are untouched.

## Results

Daily estimates on 66 games, risk one unit per primary WATCH. ROI uses the sum of net units divided by the number selected. Lower Brier means better probability accuracy across all scored sides.

| Model | All sides | Raw Brier | Combined Brier | Fair Brier | Raw ROI | Weights alone | Calibration alone | Combined ROI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 1,882 | .26261 | .24907 | .24727 | −7.17% | −7.05% | −14.56% | −15.82% |
| Minutes | 1,877 | .26094 | .24861 | .24720 | −7.36% | −7.54% | −12.17% | −14.85% |

Combined WATCH counts fell from 1,361 to 314 and 1,344 to 287 respectively. Lower total losses came from lower exposure. Approximate 95% intervals for paired Brier differences against raw use game-clustered standard errors. They do not measure profit uncertainty. In the fixed check on 24 games raw vs combined ROI was −1.15% vs −8.68% and −2.05% vs −5.23%. Neither test supports promotion.

The probability mapping pulled predictions toward 50%. With a fixed advantage threshold this tilted selections toward positive American odds. Baseline positive-price share rose from 294/1,361 to 268/314, and minutes from 294/1,344 to 201/287. Those combined positive-price selections returned −13.38% and −15.10%. Negative-price subsets also lost. A future test should calibrate deviations from the no-vig market directly and require a new evaluation period.
