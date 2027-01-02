# Publishing reviewed picks

The NBA homepage has two distinct sources. **Today's reviewed picks** reads the
manual recommendation journal. **Automated model decisions** reads the existing
approval-backed NBA service. The NFL page also displays **NFL reviewed picks**
above its automated model research. A manual recommendation never creates a model
approval, model probability, current quote, or wager record.

## Publish the existing review

Use the supported `scripts/edge-lab/decision-journal.mjs record` command, with
`recordKind: recommendation`, `provenance: conversation`, the original decision,
exact event/player/market/period/side/line/book, original review time, and truthful
source evidence. Keep personal histories and raw captures outside this public
repository. Recording happens at the actual current time; do not backdate it.

To explicitly publish only the card fields, include this object in the record's
`context`:

```json
{
  "publication": {
    "surface": "edge-reviewed-picks-v1",
    "visibility": "public",
    "matchup": "Away team at Home team",
    "priceLimit": -110,
    "reviewNote": "Use the reviewed line at the stated price limit."
  }
}
```

`priceLimit` is the original American-odds limit, not a newly generated price or
recommendation. Publish only records the user requested to display. Recover exact
prior recommendations before importing them; conditional research must retain its
conditional decision. An absent record is not evidence of a rejected play.

Run without `--apply` to validate a record first. The existing recording RPC is
idempotent by source/reference; corrections append a new record rather than
overwriting history. Verify the returned journal ID and capture time.

## Read and amend

The same-origin route is `/api/dashboard?reviewedPicks=1&sport=NBA`. It uses the
existing server credential and service-only table permissions. No browser receives
a database credential or direct journal access. The response is an allowlist of
display fields; it never returns raw context, evidence, source references, ticket
details, model approval, or model probabilities.

The feed selects the game date in `America/Chicago`. An upcoming manual BUY is
shown as **REVIEWED BUY**, with the original book/price, review timestamp, and price
limit. Prices are labeled recorded. Started games remain visible for the current
day with **Game started**, and do not count as upcoming BUYs. Prior-day reviews
must not remain on the next day's board. Feed errors keep saved cards visibly
stale rather than claiming a verified zero-pick slate.

For a withdrawal or changed recommendation, append a new record with
`previousDecisionId` pointing to the old record and the same exact
sport/event/start/player/market/period identity. Side, line, and book can change.
A public amendment should carry the publication object so its explanation can be
shown. A private amendment still suppresses its public predecessor without
revealing the private amendment's contents. Duplicate captures never resurrect a
withdrawn latest pick.

The endpoint fails unavailable on incomplete or malformed upstream reads. It does
not weaken the automated NBA approval or price-freshness checks. The header's
refresh control refreshes both sources; publishing a journal record does not
require a frontend deployment after this reader is installed.

## Reported NFL history with missing original details

When the user requests an earlier selection be retained but its original book,
price, or issue time cannot be recovered, record the known identity and line as
`REPORTED_SELECTION`. Keep unknown values null. Use the actual capture time;
never substitute the capture time for the original review time. Add
`historyOnly: true` and the user's reported original decision in
`publication.reportedDecision`. This narrowly scoped NFL history format is
displayed as a reported prior selection and never counts as an upcoming BUY.
An ordinary BUY still requires the complete original review fields.

A known later price-related update can be attached as
`publication.reviewUpdate: { decision, issuedAt, note }`. Its decision must be
AVOID, WATCH, PASS, or REVERSED, its timestamp cannot be after capture, and its note
must explain the changed terms. The update does not rewrite the original line or
claim that the original recommendation was rejected at every price. Keep raw
conversation evidence private; only the explicitly published update is returned.

NFL reviews use a bounded Chicago calendar window: six previous dates, today,
and six upcoming dates. Cards include the game date and remain visible after
kickoff while their game date is inside this window. No result or settlement is
inferred from a scheduled start. NBA keeps its current-day window. Both windows
age on the client even when a refresh fails. The NFL section has its own refresh
control so a slow automated-model request cannot prevent review refreshes.

The NFL menu shortcut is `/nfl.html#reviewed-picks`.

For an upcoming NFL prop, the public `publication.explanationBinding` may contain
the verified SportsGameOdds `sgo-event-roster-v1` link: `eventID`, `playerID`,
`startsAt`, `teamId`, and `opponentTeamId`. Copy these exact fields from the quoted
event roster; never infer a current team from a player's historical name. The
reader accepts the link only when event, player, start, sport, and both known NFL
teams match the published selection and matchup. It projects only those identity
fields. The existing public roster lookup resolves the current position for the
defense-versus-position panel. Publication does not establish participation or
model approval, and current identity enrichment is withheld after kickoff.

## Reviewed games on the Games page

`/research.html?kind=games&sport=NBA#reviewed-games` displays the selected sport's
published moneyline, spread, and total reviews above the game-market research.
The section reads the same journal feed as the combined reviewed-picks board;
do not create a second journal record just to display a pick on Games. Supported
first-half and other period reviews retain their exact period labels. Player
props do not appear in this section or contribute to its upcoming BUY count.

Changing sports disposes the previous review request and clears its cards before
loading the selected sport. Alt Lines and unsupported provider leagues hide the
review section. Its own refresh control remains available while market quotes
are loading. The NBA combined board and NFL review-history page keep their
existing scope and date windows.

## Published draft slips

`/nba.html#reviewed-slips` and `/dashboard#plays` display the explicitly public
snapshot in `sharp-service/reviewed-slips.json`. Only publish draft selections the
user has requested. This file contains display fields and public sources, never
private journal evidence, credentials, ticket details, or a stake.

Each leg preserves the exact event, player, market, line, book, quote timestamp,
and linked review ID. Sportsbook prices produce an arithmetic estimate only;
PrizePicks legs have null odds and no inferred payout. Drafts are independent of
automated parlay eligibility. The shared matchup panel supplies per-leg defense
context. Quotes over five minutes old require a recheck. A draft stops being
actionable when its first game starts and leaves the current board at Chicago
midnight. Updating this static snapshot requires the normal frontend release.

## Verification

Run the reviewed-pick API/view tests, existing NBA display tests, and normal CI.
On the hosted build, verify the displayed names, selections, recorded books and
prices, review times, and count against the explicit publication records. Confirm
the automatic count remains separate. Test an expanded card and the header
refresh at a mobile width. Follow the master-based frontend release path and
record the final production URL and commit in the release PR.

### Postgame draft history

The Postgame slip review on the dashboard and NBA page is separate from the
rolling draft feed. Keep the public draft's ID, originating Git commit,
review time, player/event identity, exact line and recorded single quote.
Keep superseded revisions in Git; do not count quote refreshes as new drafts.
Only populate final results from exact event and player matches, citing the
league or team final box score. Use null until final; a blank stat is not a
zero, and official DNP is recorded explicitly. A full slip containing a push
or DNP needs its platform's entry rules; do not infer a payout from draft prices.
The public history accepts at most 100 rows; before reaching that, date-partition
archives and expose earlier pages rather than truncating silently. Never include
private tickets, financial data, or implied official settlements in this feed.

## Pregame prop checks and NBA head-to-head context

The read-time gate evaluates an existing upcoming player BUY using
`context.publication.opportunityReview`. Live NBA PLAY rows use the same
review under `opportunityReview` on the server. Only the bounded result
and reason or expiry are returned. Journal decisions and previously graded
forecasts stay unchanged. Until a provider or reviewer supplies the evidence,
a prop cannot clear. Do not fabricate missing fields from game logs.

The review binds sport, eventId, playerId, startsAt, marketType, marketScope,
side, line, odds and book to one selection. Supply a named source, asOf at
or before issuance (less than ten minutes old), explicit AVAILABLE status,
confirmedRole (starter or bench), lineupSource, confirmedAt within one hour,
projectedWorkload (NBA minutes or NFL snap fraction), and all risk checks
listed in lib/prop-opportunity.js. Each of last5, last10 and season must
include games and the market-specific means. Rates are fractions. This
version requires ten season games. The opportunity and matchup assessments
are for the selected side. Record modelProbability and both sharp prices
at the same line. Tested shape in tests/node/prop-opportunity-fixture.mjs
is synthetic. No tracking feed is provisioned by this change. Reviewers
are responsible for source quality, matching sharp quotes and accurate
measurements. These checks validate supplied evidence, not its authenticity.

NBA matchup panels separately compare the selected full-game line to
up to five same-team appearances against that opponent within the available
reconciled archive. Counts reflect today's threshold, not historical bets.
Samples below three are marked small. Missing history never clears or
disqualifies a pick by itself. Other sports and partial-game H2H are not
covered by this archive.
