-- Filter by time and provider before reading potentially large bodies.
create or replace function public.nba_shadow_pairs_v1() returns jsonb language sql security invoker
set search_path='' as $$
 with src as materialized (
  select fetched_at as t,(body->>'rawText')::jsonb->'data' as events
  from public.winner_source_snapshots
  where fetched_at between now()-interval '24 hours' and now()
  and source_url like '%sportsgameodds%' and source_url ilike '%nba%'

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

create view public.nba_spread_shopping_grades_v1 with(security_invoker=true) as
select g.event_id,g.tip,g.phase,v.strategy,v.offer->>'book' as book,
 (v.offer->>'points')::numeric as entry,(v.offer->>'price')::integer as price,
 (v.offer->>'points')::numeric-g.closing_points as clv_points,
 case when g.grade in ('PENDING','VOID') then g.grade when x.cover>0 then 'WIN'
 when x.cover<0 then 'LOSS' else 'PUSH' end as grade,
 case when g.grade='PENDING' then null when g.grade='VOID' or x.cover=0 then 0
 when x.cover<0 then -1 when x.price<0 then -100.0/x.price else x.price/100.0 end as units
from public.nba_spread_grades_v1 g cross join lateral (values
 ('entry',jsonb_build_object('points',g.entry,'price',g.price,'book','draftkings')),
 ('same',g.evidence#>'{shopping,same}'),('best',g.evidence#>'{shopping,best}')
) v(strategy,offer)
cross join lateral (select (g.home_score-g.away_score)*g.selection+(v.offer->>'points')::numeric as cover,
 (v.offer->>'price')::int as price) x
where v.offer->>'book' is not null;

create view public.nba_spread_summary_v1 with(security_invoker=true) as
select phase,strategy,count(*) as recorded,count(*) filter(where grade='PENDING') as pending,
 count(*) filter(where grade='WIN') as wins,count(*) filter(where grade='LOSS') as losses,
 count(*) filter(where grade='PUSH') as pushes,count(*) filter(where grade='VOID') as voids,
 count(clv_points) as closes,round(avg(clv_points),3) as avg_clv_points,round(sum(units),3) as units,
 round(100*avg(units) filter(where grade in ('WIN','LOSS','PUSH')),2) as roi_pct
from public.nba_spread_shopping_grades_v1 group by phase,strategy;
revoke all on public.nba_spread_shopping_grades_v1,public.nba_spread_summary_v1 from public,anon,authenticated;
grant select on public.nba_spread_shopping_grades_v1,public.nba_spread_summary_v1 to service_role;

-- Run one minute after the existing 10-minute scoreboard collector.
-- An extra tick covers tips that fall between those slots.
select cron.schedule('nba-spread-shadow-v1','* * * * *',$job$
 select nba_shadow.kick()
 where extract(minute from now())::int % 10=4 or exists (
  select 1 from (select tips from public.nba_spread_runs_v1 order by recorded_at desc limit 1) latest,
  lateral unnest(latest.tips) as t(tip)
  where t.tip-now() between interval '5 minutes 20 seconds' and interval '6 minutes 59 seconds'
  and not exists (select 1 from public.nba_spread_shadow_v1 s where s.tip=t.tip and s.phase='pregame')
 );
$job$);
