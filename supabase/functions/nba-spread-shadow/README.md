# NBA spread shadow ledger

This Supabase worker records simulated NBA regular-season spreads only. It has
no order, alert, subscription, production decision or BUY integration. All
reads require a trusted database role. Do not publish raw book data.

## Operation

The scheduled job checks every minute and dispatches at minutes 04, 14, 24,
34, 44 and 54 UTC, one minute after the existing winner archive collector.
It can also dispatch about six minutes before a scheduled tip. The worker
accepts a single-use 90-second ticket issued by the private database function.
The worker validates the ticket with a service-only RPC before any work.
Gateway JWT verification is off for this function only. The scheduler
neither stores nor sends a project service key.

The ledger locks the first eligible record per ESPN event, scheduled tip
and phase. Early means 15–60 minutes and pregame means 5–8 minutes before
scheduled tip. A database clock constraint rejects late inserts. No
backfilling of past signals. Keep phases separate when evaluating results.

- Use the latest archived ESPN scoreboard, observed within ten minutes,
  and only scheduled games with a paired DraftKings opener and current
  two-sided spread. Require opposite lines, prices between −125 and +125
  and a unique NBA schedule match. Skip neutral venues and missing inputs.
- Read [NBA data archive](https://github.com/llimllib/nba_data) partitions
  for prior game logs, reported absences, venues and final closing lines.
  Reuse the spread, rotation, context, anchor and shopping modules from
  sharp-service. Do not substitute a future injury update or current score.
  The schedule and matchup forecast remains available when injury coverage
  is absent. Evidence stores the input features and coverage.
- Only consume existing SportsGameOdds snapshots. Missing sharp quotes
  leave movement, agreement and shopping null. Movement uses paired
  Pinnacle observations. Require at least two references for consensus.
  Record shopping only when the archived DraftKings handicap matches.
- Each prediction is graded against its own entry and American price at
  one unit risk, including overtime. Postponed, canceled and rescheduled
  games are void. An explicit ESPN final settles both phases. After six
  hours, unmatched finals retry using the official NBA team logs.
  The close must match NBA ID, ESPN ID, both teams and DraftKings.
  CLV is entry points minus closing points on the same side. Positive
  values indicate a better handicap. A missing close is null and retries
  independently of the score. Shopping grades compare with that same
  DraftKings close. Report missing closes separately.

## Private monitoring

```sql
select * from public.nba_spread_summary_v1 order by phase,strategy;
select tip,phase,away,home,case when selection=1 then home else away end as pick,
       entry,price,margin,edge_points,evidence->'agreement' as movement_alignment,
       evidence->'version' as model,grade,units,closing_points,closing_price,clv_points
from public.nba_spread_grades_v1 order by tip desc,phase limit 50;
select recorded_at,report from public.nba_spread_runs_v1 order by recorded_at desc limit 10;
select start_time,status,return_message from cron.job_run_details
where jobid=(select jobid from cron.job where jobname='nba-spread-shadow-v1')
order by start_time desc limit 12;
```

Inspect run errors and missing heartbeats. An idle minute returns zero rows
from cron. Database owners can invoke a retry with
`select nba_shadow.kick();`. It cannot override a locked record.

The initial early ATL–ORL record on December 19, 2026 used v1, which
included neutral-site history in the schedule ratings. Version v1.1 excludes
it to match the replay and preserves the original row. Filter on the
evidence version for strict comparisons.

## Deployment and checks

Apply the three timestamped migrations in order to this project only.
The dispatch URL is bound to this project. Check the migration ledger
before applying to an existing installation. The active deployment uses
index.ts, data.js and model.js, plus the transitive dependencies in
sharp-service/lib. For a flat function upload include those modules under
lib/ and rewrite the model's ../../../sharp-service/lib/ prefix to ./lib/.
Use the same commit for all files. Keep the custom ticket check enabled.

```bash
node --test tests/node/nba-spread*.test.mjs
npm ci --prefix tests/sql --ignore-scripts --no-audit --no-fund
npm --prefix tests/sql test
```
