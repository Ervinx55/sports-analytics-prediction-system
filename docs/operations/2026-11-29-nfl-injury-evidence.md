# Current NFL injury evidence

The NFL team and player loaders now fetch the requested season's public
`nflverse-data` injury CSV. The previous fixed claim that injury coverage ended
after 2024 has been removed. This integration supplies descriptive evidence; it
does not change probabilities, numerical injury adjustments, or model eligibility.

## Source and binding

- Source: `https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_<season>.csv`.
- Require the expected CSV columns, season, regular/postseason type, valid week,
  NFL team abbreviation, GSIS player ID, and recognized injury/practice designations.
- A conflicting duplicate report fails closed; identical duplicates are deduplicated.
- Match a unique schedule game by season, teams and Eastern game date, then use
  that game's exact week and season type. Player evidence additionally requires
  the same GSIS ID and team. A matching name alone is insufficient.
- Missing player or game-week rows mean `NO_MATCHING_REPORT`, never healthy,
  active, or cleared. A full-practice designation is kept separate from the game
  designation, and neither certifies the final inactive list.

## Time and freshness

The current CSV does not provide individual report publication timestamps.
`publicationTimeKnown` therefore remains false. The integration retains the real
fetch receipt and, when supplied, the HTTP `Last-Modified` time for the file. The
file timestamp is not presented as a player's report publication time.

Current game evidence requires a pre-kickoff assessment and a receipt observed
by that assessment time. Receipts older than 30 minutes and file timestamps older
than 48 hours are withheld. These are input freshness policies, not model weights.
Responses are cached for 15 minutes; failures are cached for one minute. Fetches
are bounded to eight seconds and two MiB. A failed refresh does not resurrect an
expired success. A currently downloaded report cannot be used as point-in-time
evidence for an earlier backtest cutoff.

## API fields

- `api/nflmodel`: `sourceHealth.injuries` describes the source receipt and coverage;
  each `gameContext.injuries` contains the matching game reports and any missing
  evidence reason.
- `api/nflprops` default response: `sourceHealth.injuries` describes source coverage;
  `events[].players[].opportunity.featureAvailability.injuries` contains the matched
  report, practice status, receipt, and explicit participation/inactive limitations.
  The compact `view=estimates` response keeps source health and omits player analysis.
- Both preserve `adjustmentApplied: false` and `productionEligible: false`.
  Research quote-only responses retain their existing scope; quotes alone do not
  establish injury clearance.

The default NFL page shows the source status and file update/retrieval times in
its source summary. Player cards show matched game designations and practice
statuses separately, a link to the CSV, both timestamps, and the absence of a
per-report publication time. Missing reports never display as healthy or active.
The page and API methodology retain explicit final-inactive and numerical
adjustment limitations.

## Verification

The initial regression reproduced the prior `UNAVAILABLE` status despite a valid
2026 CSV. After the repair, the focused NFL tests passed, including malformed
schema, identity/week mismatch, missing rows, report conflicts, stale/future
receipts, final-inactive separation and unchanged statistical projection checks.

A direct Node fetch on November 29, 2026 at 15:46:06 UTC parsed 3,834 reports,
32 teams, and a latest reported week of 12. The source file's HTTP modification
time was November 29 at 07:01:04 UTC. This is a source smoke check, not a claim
that every upcoming game's injury evidence or final roster is complete.

A second local runtime smoke check at 15:53:37 UTC followed real public data
through schedule binding, player identity, injury matching, opportunity output
and the card renderer:

| Field | Observed value |
| --- | --- |
| Upcoming game | `2026_12_NO_CIN`, November 29 at 18:00 UTC, week 12 |
| Player | Tee Higgins, Cincinnati WR, GSIS `00-0036410` |
| Player-stat source | `stats_player_week_2026.csv.gz`, 11,684 records |
| Injury source | 3,834 records, fetched at 15:53:06 UTC, file updated at 07:01:04 UTC |
| Matching report | Questionable; Did Not Participate In Practice |
| Runtime status | `REPORT_OBSERVED` |

Assertions confirmed the actual game, team and GSIS match; source and status
rendering; unchanged numerical projections with and without injury evidence;
and false publication-time, final-inactive, participation and adjustment flags.
This check used no paid quote API. Snap counts, Next Gen Stats and depth charts
were omitted because the check targeted injury integration, so it does not
establish full forecasting readiness or current sportsbook coverage.

After deployment, inspect `sourceHealth.injuries`, then match an upcoming event's
`gameContext.injuries` or player `featureAvailability.injuries` to its exact
season/week/team/GSIS ID. Verify that missing reports remain unknown and that
production weight and probability outputs remain governed by the existing gates.
