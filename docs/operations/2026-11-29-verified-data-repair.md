# Verified data integration — November 29, 2026

## Purpose

Connect available source evidence to the public NBA and NFL views, request the
exact market period and alternate line, and improve the reliability and honesty
of status reporting. Source coverage and forecasting validation remain separate.

## NBA availability and position

Both default and research NBA prop responses attach current official injury and
starting-role evidence through `nba-player-evidence-snapshot-v1`. Binding requires
the exact provider game, start time, team, player identifier, and a unique full
name on that team's official report. Source URLs and publication/retrieval times
remain visible. Official NBA numeric player IDs require an official roster
crosswalk before a starting role can be attached to a named provider player.

Explicit Available, Out, Questionable, Doubtful and Probable observations are
distinct from missing reports, unsubmitted reports, stale evidence and conflicts.
A player absent from an injury report is not labeled healthy or confirmed to
participate. Expected starters remain distinct from confirmed starters. Neither
establishes a complete rotation or projected minutes.

Verified roster positions retain their actual source. Broad G/F positions are
not converted into PG/SG/SF/PF by assumption. A compatible precise source or an
official confirmed starting position may supply a more specific position. A
remaining broad position can therefore still leave position-specific defensive
context unresolved.

Source work is shared across the slate, coalesced and cached briefly. Optional
evidence failure preserves successful quote retrieval. Current quote evidence
is labeled separately from the evidence saved with an older immutable decision.
Interactive NBA evidence uses an eight-second source deadline within a
nine-second total budget, retaining completed evidence if an optional roster
read stalls. Existing winner collection retains its 3.5-second source ceiling.
This addresses measured cold official reads of roughly 4.5–6 seconds that the
former 2.5-second interactive allowance could not complete.

Replaying the pre-change November 29 capture (422 market records, 130 players)
against its captured official report gave 9 Available, 32 Questionable, 21 team
report not submitted and 360 not-listed market records. These are observations
from that dated replay, not a current slate count or a tally of independent bets.
No model probability was created by the enrichment.
A subsequent actual public-source check at 15:57:27 UTC completed in 4.883
seconds, returned 23 successful HTTP responses, attached the same availability
distribution, and supplied sourced position evidence to 414 of those records.
Expected starting roles were attached to 327 records; these were not promoted
to confirmed starting roles or complete rotations.

## NFL injury evidence

The current-season nflverse CSV replaces the fixed claim that the source ended
after 2024. Exact season/week/team/GSIS matching supplies evidence to team game
context and individual player opportunity analysis. A real November 29 fetch
parsed 3,834 records, with a latest reported week of 12. File retrieval and HTTP
modification timestamps are preserved; the CSV provides no individual report
publication timestamp. Final inactive lists remain a separate source.

See [NFL source and freshness details](2026-11-29-nfl-injury-evidence.md).

## Exact market coverage

The research request contract supports `period=game|1h`,
`includeAltLines=true|false`, and validated comma-separated `markets`.
NBA research supports points, rebounds, assists, made threes, P+R, P+A, R+A and
P+R+A. Coverage describes what was actually returned; an available request type
does not establish that every bookmaker offers it.

Full-game and first-half observations, and main and alternate offers, retain
separate identities. An alternate requires its own availability and quote
timestamp. Opposite prices must match the exact line and period. First-half
two-way moneylines do not acquire an unconditional probability without handling
tie/void settlement. Unsupported provider fallback scopes cannot substitute a
full-game quote for a first-half request.

Research responses are limited to 3,200,000 UTF-8 JSON bytes, including final
NBA explanation and availability enrichment. A large response retains whole
paired player-market records or game outcome groups, with event distribution
and preference for main prop lines. Returned, omitted and byte counts are
reported explicitly. Users can narrow the requested market to retrieve more
relevant lines. A synthetic 7,328,909-byte enriched response was reduced to
3,134,138 bytes while retaining 2,033 paired records across all three events;
2,767 omitted records were reported. This is a size/integrity test, not observed
live market coverage.

The frozen prospective collector remains unchanged. New quote coverage does not
create an independent first-half, combined-statistic or alternate-line model.
Historical full-game context is not a first-half projection.

## Winner status and dashboard metadata

The public winner-status request returned HTTP 503 twice during the initial
audit. Subsequent direct database execution succeeded, including under the
service role; the live endpoint also recovered to HTTP 200 before this repair.
The exact cause of those earlier intermittent failures was not established.

The standalone read now has an eight-second deadline instead of sharing a
2.5-second phase allowance. After a transient transport failure or HTTP
502/503/504, it retries once with a separate four-second deadline. Concurrent
status requests share the pending read; completed results are not cached as
current readiness. Auth failures and collection reads/writes do not retry.
The collection path still reserves 27.5 seconds for pending reads, source work
and append. A slow healthy local HTTP RPC failed the old deadline and passed
the new deadline. Failures expose a fixed, sanitized category with no upstream
body; logs also retain an upstream HTTP status where available. An uncertain
append is never retried inside the exhausted request or represented as rolled
back. An intermittent failure in the first preview check motivated the bounded
retry; this improves read resilience without claiming its precise cause is known.

NBA and other non-MLB dashboard views no longer default missing model metadata
to `MLB-v7-audit` or claim that unobserved weights are frozen. Missing weight
metadata is displayed as Not reported.

## What remains unverified

- A fitted, calibrated minutes/rotation distribution and quantitative effects
  of teammate absences, role changes and defensive matchups.
- Independent first-half and joint combined-statistic forecasts; correlated
  multi-leg outcome probabilities and validated treatment of pushes/voids.
- Broad-position players without a precise supported positional mapping.
- Official starters, restrictions or final inactives before their sources
  publish them; genuinely missing or stale source observations remain unknown.
- Sufficient chronological, independent-game confirmation of predictive quality
  and value relative to contemporaneous market prices. More quote rows do not
  substitute for independent games or an untouched evaluation period.
- Account-specific DFS payouts, promotions, void terms and exchange execution
  costs/depth where they have not been supplied or verified.
- Complete wager accounting: statistical outcome grades alone do not establish
  that a wager was placed, its stake, settled payout or realized ROI.

These limitations stay explicit. This release changes data integration and
coverage, not model promotion criteria or BUY eligibility.

## Verification record

The final integrated code passed 1,025 Node tests; PostgreSQL journal/integrity
tests passed 16/16 and Python tests passed 154/154. Initial failing
regressions reproduced the disconnected NBA availability, obsolete NFL source
status, overly short standalone winner read and incorrect dashboard model
fallback. Final browser, CI and deployed checks are recorded with the pull
request. No hosted schema or stored historical decision was changed.

The initial PR preview returned all eight NBA player-market categories with
official availability evidence (559 market records across 10 events after the
size cap), current NFL injury data and 109 matched player-report observations,
and first-half game markets with 192 alternate quote sides across four checked
events. The DraftKings first-half player-points request returned zero matching
quotes in that window; the UI reports that coverage gap. These are observations
from the November 29, 2026 preview, not guarantees that the same markets or
reports remain available later.
