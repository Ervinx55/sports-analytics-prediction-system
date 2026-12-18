# NBA DvP cutoff verification guard — 2026-12-18

## Problem

FantasyPros and NBA House both expose NBA season labels, but neither source currently provides a verifiable game-level statistical cutoff in the parsed DvP rows. Matching season labels do not prove that the samples contain the same games.

## Change

The independent rank cross-check now reports a separate `cutoffStatus`:

- `MATCHED`: both sources provide a non-empty, single, identical cutoff for every row in the exact position/stat comparison.
- `UNVERIFIED`: one or both sources do not provide a cutoff.
- `MISMATCH`: both sources provide cutoffs but they differ or are internally inconsistent.

The comparison status is `CUTOFF_UNVERIFIED` or `CUTOFF_MISMATCH` when cutoff alignment is not established. Rank-difference metrics remain visible as descriptive diagnostics, but must not be described as provider agreement/conflict when cutoffs are not matched.

## Safety contract

- Exact position, statistic, matching season label and full 30-team coverage remain required.
- No raw-value comparison is introduced.
- No agreement/conflict threshold is introduced.
- DvP remains explanation-only and cannot set Over/Under direction, modify a projection, or authorize BUY/AVOID.
- This change does not alter model weights, production data, secrets, schedules or deployment settings.

## Validation

Tests cover unverified, matched and mismatched cutoff cases, along with existing season and team-coverage guards. CI must pass before merge.
