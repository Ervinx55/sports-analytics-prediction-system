# CBS supplemental NFL injury evidence

CBS is an additional source for the NFL injury evidence views. It retains a
separate identity from the primary nflverse feed. The source URL is
https://www.cbssports.com/nfl/injuries/.

## Acquisition and source separation

The primary CSV and CBS page are requested concurrently and cached independently.
CBS acquisition is bounded to six seconds and two MiB, with shared in-flight
work, a five-minute successful cache and a one-minute failure cache. A denied,
changed, incomplete or stale source remains unavailable. The application does
not retry an access denial or substitute an expired success.

CBS acquisition cannot remove valid nflverse reports. Public source health
contains coverage, receipt and date-precision metadata; it excludes both sources'
raw row collections. Raw HTML is neither stored in the repository nor rendered
in the interface.

## Matching

The existing nflverse matcher first establishes the unique season, game, week,
team and GSIS report context. CBS comparisons require an unambiguous full-name,
team and compatible-position match against those current primary reports.
Meaningful name suffixes are preserved. The GSIS identifier and CBS profile
identifier remain separate.

For a player card, the originally requested full player name must also match.
The existing statistical model's name helper is not used to establish this
crosswalk because that helper can remove suffixes. All primary reports for the
game are considered when checking uniqueness, even when a card requests only
one player.

Direct comparisons require the CBS record to identify the same week, opponent
and home/away relationship. Records without those details may supply context
but cannot establish that a designation applies to the target game. Expected
return weeks are not treated as the week of a game designation. A record for
another week, opponent or team cannot corroborate the selected game.

This integration does not create a roster crosswalk for players who have no
matching primary report. Such players remain unmatched, rather than acquiring
an identity from a similar name or an initials-only label.

## Dates and freshness

Source calendar dates remain separate from exact retrieval timestamps. A date
without an unambiguous source-supported year cannot become a fully specified
ISO date. No midnight timestamp or timezone is invented. Exact individual
publication times remain unverified.

Current comparisons require a receipt no later than the assessment and before
kickoff, no more than 30 minutes old, and a valid source date that is not in the
future or more than seven calendar days old. These are evidence freshness
policies, not numerical model adjustments. A recent retrieval cannot make an
old report appear recently updated. The CBS calendar date is not ordered
against nflverse's file modification timestamp as if both described the same
event.

## Reconciliation and display

The primary report remains visible. CBS reports appear in a separate section
with the source link, date precision and retrieval time. Comparable game
designations can agree or differ; both observations remain visible when they
differ. A practice status and a game designation describe different things and
are not automatically a contradiction.

`AVAILABLE` describes a usable source, not a player cleared to participate.
Missing, ambiguous, stale and inaccessible observations remain explicit. Every
observation retains false participation, official-inactive, numerical-adjustment
and production-eligibility flags. CBS cannot satisfy the separate official
inactive-list requirements of winner readiness.

The integration reaches `sourceHealth.injuries.cbs` in NFL team/player model
responses and the `cbs` field inside matched injury evidence. The default NFL
page displays the source summary and player comparisons. Quote-only Research
responses retain their current collection scope; they do not acquire an injury
clearance from an unrelated model response.

## Verification

Regression coverage checks source failure isolation, bounded/cache behavior,
schema and season validation, exact versus ambiguous player/game identity,
suffix preservation, calendar-date precision, future/stale observations,
disagreements and context-only records. Display checks preserve the numerical
model/market values and SHADOW status while exercising untrusted strings and
source URLs. Final CI and deployed observations are recorded in the pull
request; successful source checks do not establish predictive calibration.

The actual CBS loader completed in 2.381 seconds at 16:58:03.843 UTC on
November 29, 2026, with 493 parsed rows across all 32 teams and a latest calendar
date of November 29. A fresh primary-source check returned 3,834 rows. The
combined runtime matched Tee Higgins and Andrei Iosivas for the upcoming
New Orleans at Cincinnati game, preserving distinct source identifiers and
calendar-date precision. Those observations are dated checks, not a guarantee
of continuing coverage or official participation.
