-- Shadow only. No writes to production picks, approvals or betting routes.
create schema nba_shadow;
revoke all on schema nba_shadow from public, anon, authenticated;
create table nba_shadow.dispatch (
 singleton boolean primary key default true check(singleton),
 token uuid not null default gen_random_uuid(), issued timestamptz, request_id bigint
);
insert into nba_shadow.dispatch default values;

create table public.nba_spread_shadow_v1(
 event_id text not null, tip timestamptz not null, phase text not null,
 recorded_at timestamptz not null default clock_timestamp(),
 home text not null, away text not null, nba_id text not null, selection smallint not null check(selection in (-1,1)),
 entry numeric not null, price integer not null check(abs(price) between 100 and 125),
 margin double precision not null, evidence jsonb not null,
 primary key(event_id,tip,phase),
 check(home<>away and (evidence->>'productionEligible') is not distinct from 'false'),
 check((phase='early' and tip-recorded_at between interval '15 minutes' and interval '60 minutes')
 or (phase='pregame' and tip-recorded_at between interval '5 minutes' and interval '8 minutes'))
);
create table public.nba_spread_results_v1(
 event_id text not null, tip timestamptz not null, outcome text not null check(outcome in ('FINAL','VOID')),
 home_score int, away_score int, recorded_at timestamptz not null default clock_timestamp(),
 primary key(event_id,tip),
 check(outcome='VOID' or (home_score is not null and away_score is not null and home_score>0 and away_score>0 and home_score<>away_score and recorded_at>tip))
);
create table public.nba_spread_closes_v1(
 event_id text not null,tip timestamptz not null,home_line numeric not null,
 home_price int not null,away_price int not null,recorded_at timestamptz not null default clock_timestamp(),
 primary key(event_id,tip),check(recorded_at>tip and abs(home_price)>=100 and abs(away_price)>=100)
);
create table public.nba_spread_runs_v1(
 recorded_at timestamptz primary key default clock_timestamp(),tips timestamptz[] not null,report jsonb not null
);
do $$
declare tab text;
begin
 foreach tab in array array['nba_spread_shadow_v1','nba_spread_results_v1','nba_spread_closes_v1','nba_spread_runs_v1'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',tab);
  execute format('grant select,insert on public.%I to service_role',tab);
 end loop;
end $$;

create view public.nba_spread_grades_v1 with(security_invoker=true) as
select s.*,r.home_score,r.away_score,r.recorded_at as settled_at,
 case when r.outcome='VOID' then 'VOID' when r.outcome is null then 'PENDING'
 when x.cover>0 then 'WIN' when x.cover<0 then 'LOSS' else 'PUSH' end as grade,
 case when r.outcome='VOID' then 0 when r.outcome is null then null
 when x.cover<0 then -1 when x.cover=0 then 0 when price<0 then -100.0/price else price/100.0 end as units,
 c.home_line*s.selection as closing_points,
 case when s.selection=1 then c.home_price else c.away_price end as closing_price,
 s.entry-c.home_line*s.selection as clv_points,
 abs(s.margin*s.selection+s.entry) as edge_points
from public.nba_spread_shadow_v1 s
left join public.nba_spread_results_v1 r using(event_id,tip)
left join public.nba_spread_closes_v1 c using(event_id,tip)
cross join lateral (select (r.home_score-r.away_score)*s.selection+s.entry as cover) x;
revoke all on public.nba_spread_grades_v1 from public,anon,authenticated;
grant select on public.nba_spread_grades_v1 to service_role;

-- One-use, short-lived capability for this worker only. No project key in cron.
create function public.consume_nba_shadow_v1(ticket uuid) returns boolean
language sql security definer set search_path='' as $$
 with claimed as (update nba_shadow.dispatch set issued=null where token=ticket
  and issued>clock_timestamp()-interval '90 seconds' returning 1)
 select exists(select from claimed)
$$;
revoke all on function public.consume_nba_shadow_v1(uuid) from public,anon,authenticated;
grant execute on function public.consume_nba_shadow_v1(uuid) to service_role;

create function nba_shadow.kick() returns bigint language plpgsql security definer set search_path='' as $$
declare ticket uuid; req bigint;
begin
 update nba_shadow.dispatch set token=gen_random_uuid(),issued=clock_timestamp() returning token into ticket;
 select net.http_post(url:='https://yeoxroijaptomomshdii.supabase.co/functions/v1/nba-spread-shadow',
 headers:=jsonb_build_object('Content-Type','application/json','x-shadow-ticket',ticket),
 body:='{}'::jsonb, timeout_milliseconds:=55000) into req;
 update nba_shadow.dispatch set request_id=req;
 return req;
end $$;
revoke all on function nba_shadow.kick() from public,anon,authenticated;

-- Reuse already-collected NBA quotes. Do not trigger a paid provider call.
create function public.nba_shadow_pairs_v1() returns jsonb language sql security invoker
set search_path='' as $$
 with src as materialized (
  select fetched_at as t,(body->>'rawText')::jsonb->'data' as events
  from public.winner_source_snapshots
  where fetched_at between now()-interval '24 hours' and now()
  and source_url like '%sportsgameodds%' and source_url ilike '%nba%'
  and body->>'rawText' like '%game-sp-%'
 ), ev as (
  select t,e#>>'{teams,home,names,short}' as h,e#>>'{teams,away,names,short}' as a,
   (e#>>'{status,startsAt}')::timestamptz as tip,
   e#>'{odds,points-home-game-sp-home,byBookmaker}' as home,
   e#>'{odds,points-away-game-sp-away,byBookmaker}' as away
  from src cross join lateral jsonb_array_elements(events)e where e->>'leagueID'='NBA'
  and coalesce(e#>>'{status,started}','false')='false'
 ), pairs as (
  select h,a,t,tip,b,home->b hp,away->b ap from ev cross join lateral jsonb_object_keys(home)b
  where tip between now() and now()+interval '65 minutes' and t between tip-interval '24 hours' and tip-interval '5 minutes'
  and b in ('pinnacle','circa','bookmakereu','draftkings','fanduel','betmgm','caesars','bovada')
 ), consolidated as (
  select h,a,t,tip,jsonb_object_agg(b,jsonb_build_array((hp->>'spread')::numeric,(ap->>'spread')::numeric,
    (hp->>'odds')::int,(ap->>'odds')::int,hp->>'lastUpdatedAt',ap->>'lastUpdatedAt')) books
  from pairs where hp->>'available'='true' and ap->>'available'='true' group by h,a,t,tip
 ) select coalesce(jsonb_agg(consolidated),'[]'::jsonb) from consolidated
$$;
revoke all on function public.nba_shadow_pairs_v1() from public,anon,authenticated;
grant execute on function public.nba_shadow_pairs_v1() to service_role;
