# NBA rotation risk: first development pilot

**Recommendation: do not change production.** The simple blanket minutes
adjustment barely changed average error. The next useful comparison models
rotation risk by role from time-stamped pregame inputs, rather than assuming
every regular rotation player loses the same minutes when a game is lopsided.

## What was evaluated

- NBA dates October 21–November 9, 2026, before the separate live November
  minutes study opened. All 151 matching regular-season final scoreboards and
  box scores reconciled on game/team IDs, scores and team playing time.
- Through November 2: fit the wide-gap residual adjustment, using 215 player-games
  across 25 games that had sufficient earlier history. November 3–9: later
  retrospective evaluation on 453 player-games across 47 games.
- Baseline is the last five same-team appearances' average minutes, not the
  production model. The sample is restricted to actual participants with five
  prior appearances and a pregame average of at least 24 minutes.
- The game mismatch metric is computed from earlier-day score margins only,
  not an observed final margin or an actual historical betting spread. No
  same-date outcome is used as input. The frozen fit applies a shrunk −0.164
  minute adjustment to everyone in its wide-gap group (20 evaluation games).
- Game-balanced absolute minutes error was 4.299 minutes versus 4.292.
  In the wide-gap subset it was 4.480 versus 4.465. No claim of statistical
  improvement, prop accuracy, expected value, or profitability follows.
  This retrospective slice is development data, not a registration or holdout
  that can be reused as evidence for launch.

## Reproduction

Fetch official NBA Stats ScoreboardV3 for each league day into
`scores/YYYYMMDD.json` using
`https://stats.nba.com/stats/scoreboardv3?GameDate=YYYY-MM-DD&LeagueID=00`.
Fetch each selected final official NBA game ID into `boxes/GAMEID.json` via
`https://stats.nba.com/stats/boxscoretraditionalv3?GameID=GAMEID&StartPeriod=0&EndPeriod=0&StartRange=0&RangeType=0`.
`source-receipts.json` records the exact byte digests; later provider revisions
may differ. Run:

```sh
python scripts/evaluation/normalize-nba-rotation-pilot.py /path/to/archive
node scripts/evaluation/nba-rotation-risk-pilot.mjs /path/to/archive/input.json
```

## Evidence required before a paid picks launch

1. Preserve the current frozen minutes experiment and review it only after
   its scheduled cutoff. Design any subsequent trial as a separate candidate.
2. Before capturing results, register a new future window with the candidate,
   incumbent, exact markets and same-time market baseline. Capture pregame
   lines/prices, availability, starter/role evidence, canonical event IDs and
   forecasts before tip. Record final box scores separately. Report coverage,
   paired calibration and error, and uncertainty clustered by games or dates.
3. Keep moneylines, exact spreads, and each prop family separate. For featured
   two-leg slips, save a real offered combined payout, joint-probability method,
   and any push/void rules. Publish the historical draft ledger separately
   from actual wagers or payouts. Compare flat units with sizing methods on
   paper only after the joint inputs are supported.
4. Track how often sufficiently supported plays appear, including no-play
   slates, without lowering the bar to fill a quota. Do not market guarantees
   or unverified profit. A free research beta can test presentation and
   reliability without claiming the picks are ready for a subscription.
