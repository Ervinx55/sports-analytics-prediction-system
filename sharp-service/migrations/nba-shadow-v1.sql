create table public.nba_shadow_pairs_v1 (
 id text primary key,
 tip timestamptz not null,
 captured timestamptz not null default clock_timestamp(),
 forecast jsonb not null,
 grade jsonb,
 check(captured < tip),
 check(jsonb_typeof(forecast)='object' and forecast->>'version'='nba-pair-v1'),
 check(grade is null or jsonb_typeof(grade)='object')
);
alter table public.nba_shadow_pairs_v1 enable row level security;
revoke all on public.nba_shadow_pairs_v1 from public,anon,authenticated,service_role;
grant select,insert on public.nba_shadow_pairs_v1 to service_role;
grant update(grade) on public.nba_shadow_pairs_v1 to service_role;
create index nba_shadow_time_v1 on public.nba_shadow_pairs_v1(tip);
create index nba_shadow_pending_v1 on public.nba_shadow_pairs_v1(tip) where grade is null;
create table public.nba_shadow_ticks_v1(slot bigint primary key);
alter table public.nba_shadow_ticks_v1 enable row level security;
revoke all on public.nba_shadow_ticks_v1 from public,anon,authenticated,service_role;
grant select,insert on public.nba_shadow_ticks_v1 to service_role;
