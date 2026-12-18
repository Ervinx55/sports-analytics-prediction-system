# Edge Lab production inventory refresh — 2026-12-18

## Scope and safety

This is a read-only inventory capture from Supabase project `yeoxroijaptomomshdii`.
No database DDL, data writes, scheduled-job changes, Edge Function deployments,
Vercel deployments, or credential changes were performed.

The previous schema inventory was captured on 2026-09-23 and no longer
represented the live project. The previous cron inventory was captured on
2026-09-24. Both manifests have now been refreshed from read-only production
queries so the drift checker has a current comparison point.

## Current inventory

| Object | Live count |
|---|---:|
| Public tables | 92 |
| Public views | 36 |
| Public functions | 117 |
| Public indexes | 215 |
| Extensions | 7 |
| Public RLS table states | 92 |
| Public grants records | 243 |
| Scheduled cron jobs | 66 |
| Active cron jobs | 32 |
| Inactive cron jobs | 34 |
| Applied migration records | 95 |
| Active Supabase Edge Functions | 69 |

The production migration history matched all 95 recorded production migrations.
The live Edge Function list matched all 69 expected deployed observations after
adding `market-vig-analytics` v2 and its migration to the repository manifests.

## Inactive scheduled jobs

The following jobs were observed inactive. They have not been re-enabled.

- MLB: `mlb-model-audit-hourly`, `mlb-player-prop-clv-5min`,
  `mlb-player-props-capture-hourly`, `mlb-player-props-grading-live`,
  `mlb-sharp-clv-10min`, `mlb-sharp-sources-5min`,
  `mlb-team-market-grading-live`, `mlb-verification-gate-5min`,
  `mlb-weather-park-5min`.
- Governance: `model-governance-6hour`.
- Performance ledger automation: all CFB, MLB, NBA, NFL, NHL, soccer and
  tennis performance capture/settlement jobs, plus `performance-health-5min`.

The 24 performance-ledger capture/settlement jobs are explicitly created
inactive by `20261029023519_register_prediction_performance_jobs.sql`.
The live snapshot shows the CFB and winner research collection jobs active,
even though their original migrations disabled them; the live state is the
current authority. The nine inactive MLB jobs and `model-governance-6hour`
still need an operator-level reason recorded.

The inactive performance jobs may be deliberate shadow-only or cost controls.
Confirm the intended operating policy and each job's provider budget and
authorization before enabling any of them.

## Coverage and automation status

- Active scheduled research/market collection exists for NBA props, NFL exact
  prices, CFB research, and several MLB market/verification tasks.
- The MLB player-prop capture, grading, sharp-source and verification jobs are
  inactive in the current snapshot.
- The performance-ledger capture and settlement jobs for NBA, NFL, MLB, CFB,
  NHL, soccer and tennis are inactive.
- The shared public-roster adapter currently covers NBA and NFL only. The
  shared public-matchup adapter covers NBA, NFL, NHL, MLB and CFB; CBB is not
  represented there. This means all-sport player identity and position
  verification is not yet complete.

Do not label a sport or market fully supported just because its database tables
or scheduled job definitions exist. Require verified player/team identity,
fresh data, current lines and a validated model before publishing a pick.

## Supabase advisor findings

All returned findings were INFO-level; no WARN or ERROR findings were returned.

- 97 tables across the project were reported as RLS-enabled with no policies.
  A separate privilege check found 13 public tables with SELECT grants to both
  `anon` and `authenticated` despite having no RLS policies. RLS therefore
  blocks row reads today, but the grants are unnecessary exposure surface.
  Review whether any client code still targets these tables before revoking
  the grants. Do not add broad client policies just to silence the lint.
  The 13 tables are: `candidate_grades`, `game_results`,
  `market_grade_observations`, `market_snapshot_runs`, `market_snapshots`,
  `model_audit_observations`, `model_registry`, `player_prop_observations`,
  `player_prop_results`, `sharp_gate_history`, `sharp_market_clv`,
  `sharp_source_quotes` and `team_market_results`.
- 16 foreign keys were reported without covering indexes. Review query plans
  and write volume before adding indexes.
- 68 indexes were reported unused. This is not sufficient evidence to drop
  them; several may support infrequent or future workflows.
- One Auth database-connection allocation advisory was reported.

## Remaining operator action

## Follow-up drift verification — 2026-12-18

The repository Actions secrets `SUPABASE_ACCESS_TOKEN` and
`SUPABASE_DB_PASSWORD` were configured, and a manual read-only drift run
completed its production inspection successfully. Credential preflight passed.
The schema/security, migration and cron inventories had no differences.

The first function comparison found 69 changed version fields, with no missing
or unexpected functions. Every live function had the same status, `verify_jwt`
setting and deployed bundle SHA-256 as the manifest; every live version was
exactly one greater than the recorded version. This is version-metadata drift,
not evidence of changed function source. The manifest's version fields are being
synchronized to the observed live values while preserving the historical source
snapshot directories and their provenance. No production functions are being
redeployed.

The workflow's nonzero exit is expected until this metadata-only manifest update
is merged and the read-only check is rerun. Do not treat this update as approval
to deploy recovered snapshots or change production.
