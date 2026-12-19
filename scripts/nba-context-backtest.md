# NBA player impact, matchup efficiency and travel replay

Retain the injury and rotation model as the research control. No live changes.
All versions lost money at the archived closes through December 18, 2026.
This is the same evaluation period used in prior research. It is not a fresh
prospective test.

| Added to injury and rotation model | Mean absolute margin error | Against spread | ROI |
|---|---:|---:|---:|
| None | 11.253 | 757–752 | −4.40% |
| Player impact | 11.211 | 751–758 | −5.21% |
| Matchup efficiency | 11.270 | 750–759 | −5.27% |
| Travel | 11.250 | 759–750 | −4.16% |
| All three | 11.214 | 757–752 | −4.42% |

The combined version switched 174 sides, gaining 87 wins and losing 87.
It lost 66.75 units compared with 66.44 for the control. The closing spread
itself averaged 10.847 points of error. Paired change versus control was
−0.040 points with an approximate 95% interval of −0.102 to +0.021,
resampling slate dates 5,000 times. This ignores dependence across days.
The subset with at least three points of disagreement went 249–262 (−7.23%).

The combined forecast went 573–589 (−6.00%) in 2025–26 and 184–163
(+0.84%) in partial 2026–27. DraftKings supplied 1,321 closes and ESPN BET
filled 188 gaps. Risk one unit per game at the selected side's closing price.
The odds only enter grading. See [prior methodology](nba-rotation-backtest.md)
for availability assumptions and archive limitations.

## Design

Each game uses only earlier slate dates. The control already incorporates
schedule, recent rotations, availability and short-window production.

- Rate players across teams over 365 days with 180-day half-life. Combine
  per-minute Game Score centered at 0.30 and half the on-court plus/minus
  relative to the team margin, shrunk with 300 and 1,200 prior minutes
  respectively. Express per 48 minutes and compare projected strength and
  its change from the 63-day minute mix. These are box-score proxies, not
  isolated causal effects. With no valid two-team rotation, both deltas are zero.
- Over up to 63 days of same-season play, blend offensive and opposing allowed
  points per 100 possessions. Compute a second estimate using 70% offensive
  and 30% opponent-allowed three-point attempt share, averaging shooting
  percentages, shot volume and made free throws per 100. Use its deviation
  from the first estimate to measure shot-profile interactions.
- Approximate great-circle miles from the previous game city in thousands.
  Weight by 1, 0.5, 0.25 or zero for one, two, three or more days between
  games. Subtract home burden from away burden. Use zero differential for
  unknown venues. This cannot identify actual itineraries or sleep loss.

Fit independent regressions and one joint regression to the control residual
on 3,499 games in 2021–22 through 2023–24. Validation MAE on 1,163 games
in 2024–25 was 10.750 for the control, 10.708 for impact, 10.731 for
matchup, 10.747 for travel and 10.696 combined. Freeze all weights before
grading. Joint coefficients describe residuals after correlated inputs,
not standalone effects.

## Reproduce

Run the [rotation replay](nba-rotation-backtest.md) first, retaining its
temporary directory and the same source partitions.

```bash
set -e
python scripts/nba-context-input.py "$d" "$d/rotation.json" > "$d/context.json"
node scripts/nba-context-replay.mjs "$d/context.json" "$d/candidate.json" > "$d/enriched.json"
python scripts/nba-context-fit.py "$d/enriched.json"
node scripts/nba-context-grade.mjs "$d/enriched.json" "$d/f58.json"
node --test tests/node/nba-spread*.test.mjs
```
