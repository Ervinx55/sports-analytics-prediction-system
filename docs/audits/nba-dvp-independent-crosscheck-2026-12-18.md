# NBA DvP independent-source cross-check

## Scope

The NBA public-matchup refresh now requests FantasyPros and NBA House concurrently for every supported statistic. FantasyPros remains the only source of player-position rows exposed to the existing matchup evidence path. NBA House rows are retained as cross-check-only evidence and do not silently replace or supplement incomplete FantasyPros rows.

## Comparison contract

- Compare exact position and statistic only.
- Require matching season labels and complete, unique coverage for all 30 NBA teams in both sources.
- Compare each source's within-source team rank ordering, not raw numeric values.
- Report median, mean, and maximum absolute rank differences for descriptive review.
- Return MISSING_SOURCE_DATA, SEASON_MISMATCH, or INCOMPLETE_COVERAGE when prerequisites fail.
- A complete comparison is labeled COMPARABLE_RANKS_NO_VERDICT.

## Why there is no agreement/conflict verdict yet

FantasyPros does not publish the denominator for its position averages. NBA House describes per-game averages and documents a different position-assignment approach. Raw values therefore are not on a sufficiently established common measurement basis. Rank ordering is a safer descriptive comparison, but no historical calibration set currently justifies a numeric agreement/conflict threshold.

The service deliberately does not invent a threshold. A rank comparison cannot set Over/Under direction, change a projection, or authorize a BUY. DvP remains explanation-only. A future threshold requires archived same-season source pairs, independent validation, and regression tests before any verdict label is introduced.

## Runtime safeguards

- Both sources are fetched independently and concurrently.
- Retrieval timestamps remain separate from statistical season/cutoff labels.
- Cross-check-only NBA House rows do not enter the existing displayed row set or coverage calculations.
- Missing, mismatched-season, or incomplete source data is explicitly labeled rather than inferred.
- Existing production eligibility remains false and production weight remains zero.