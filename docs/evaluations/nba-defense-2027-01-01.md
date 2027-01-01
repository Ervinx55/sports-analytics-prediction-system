# NBA defense study · January 1, 2027

Development only. No production changes, wagers, historical writes or trial modifications. Keep the threshold provisional.

## Live checks

Run from repository root with a verified NBA ID, team, opposing team, role, season, market, side and future ISO tip. Example for January 1:

```sh
node scripts/edge-lab/nba-study.mjs 1641718 UTA BOS PG 2026-27 assists OVER 2027-01-02T02:30:00Z
```

The standalone tool cannot issue BUY. The roster position is an input, never inferred from a name. NBA.com league game logs supply appearances, shot volume and meetings. NBA.com tracking supplies passing, possessions and rebounding. Advanced player stats supply usage. Compare tracking GP and corresponding box averages against positive-minute games. Defense ranks use PickFinder’s per-player season, last 10 and last 5 by opponent and position. The page date and retrieval time are different. The published league average is not assumed to be a rolling average.

The preview adds an independent veto after the existing strict review in the reviewed picks, draft and live decision paths. A pre-existing review is required, including a roster with numeric nbaId, team and opponent NBA abbreviations, teamId and opponentTeamId, exact position, eventId and playerId. Fail closed on unmapped identities or stale, conflicting or unavailable data. This does not manufacture pre-issuance evidence. Existing upstream rows without a complete review will stay blocked. It does not supply automatic injury impact, verified roles, lineup comparability, teammate rebound competition, shot quality or executable sharp quotes. These still require separate evidence. The review stays private.

## Two-day threshold sensitivity

The private V3 ledger had 585 settled pre-tip forecasts across December 30–31, 2026 Central, including just three actionable selections. One unit risked at recorded American odds on each retained direction. No fees, slippage, Kalshi equivalents or parlay pricing.

| Sample | No veto | Top/bottom 3 | Top/bottom 5 | Top/bottom 7 |
|---|---:|---:|---:|---:|
| Original V3 selections, wins/kept | 2/3 | 1/1 | 1/1 | 0/0 |
| Original V3 simulated units | +1.62 | +1.64 | +1.64 | 0 |
| Hypothetical PASS directions, wins/kept | 339/582 | 276/454 | 248/404 | 227/362 |
| Hypothetical PASS ROI | +0.56% | +4.75% | +5.51% | +7.86% |

The five-rank filter excluded one actual win and one loss. The PASS stress test forces the higher V3 probability side on every declined line. It is not a strategy return. Its unfiltered versus filtered ROI was −1.54% vs +4.73% on Dec 30 and +2.04% vs +6.09% on Dec 31. The forward subset remained negative (−4.48% after filtering). The center subset went from 47/85 to 37/60. These observations are correlated by game and player.

ESPN provided 506 completed boxes. Use the latest prior same-team position, grouping guards, forwards and centers. Compute allowances per positive-minute player, ranking ascending across 30 opponents, with tied averages sharing a rank. Use only earlier games, excluding the capture day and the preceding local day. Exclude opportunities against a top-k defense for overs or a bottom-k defense for unders in any window. Reconstructed boxes may have corrections. They are not time-stamped feed snapshots. This tests a broad-position proxy, not exact PG/SG or SF/PF ranks, nor the other gates. Never backfill historical decisions with today's defense page. Require prospective validation with archived exact positions before promotion.

## Reproduce locally

Use a private scratch directory and Python 3.11+. Run scripts/edge-lab/collect-defense-boxes.py there. Export only the following read-only result in pages of 25, one r array per line to a private file named rows. Do not commit the data. Then run scripts/edge-lab/replay-nba-defense.py with the scratch directory argument.

```sql
select jsonb_build_array(forecast->>'game',forecast->>'athlete',forecast->>'team',
 forecast->>'market',forecast->>'v3Side',forecast->'line',forecast->'over',forecast->'under',
 forecast->'v3',grade->'actual',captured,tip,forecast->>'overAt',forecast->>'underAt') r
from public.nba_shadow_pairs_v1
where grade->>'status'='FINAL' and captured<tip and tip<'2027-01-01 12:00Z'
order by id limit 25 offset 0
```
