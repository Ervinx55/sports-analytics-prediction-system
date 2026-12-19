-- Read-only. Bind inclusive and exclusive UTC tip bounds as $1 and $2.
with snapshots as materialized (
 select fetched_at,(body->>'rawText')::jsonb->'data' as events
 from public.winner_source_snapshots
 where source_url like '%sportsgameodds%' and source_url ilike '%nba%'
 and fetched_at >= $1::timestamptz - interval '15 minutes' and fetched_at < $2::timestamptz
), games as (
 select fetched_at as t, (e#>>'{status,startsAt}')::timestamptz as tip,
 e#>>'{teams,home,names,short}' as h,e#>>'{teams,away,names,short}' as a,
 e#>'{odds,points-home-game-sp-home,byBookmaker}' as home,
 e#>'{odds,points-away-game-sp-away,byBookmaker}' as away
 from snapshots cross join lateral jsonb_array_elements(events) e
 where e->>'leagueID'='NBA' and coalesce(e#>>'{status,started}','false')='false'
), latest as (
 select distinct on (tip,h,a) * from games
 where tip >= $1::timestamptz and tip < $2::timestamptz
 and t between tip-interval '15 minutes' and tip-interval '5 minutes'
 and home is not null and away is not null
 order by tip,h,a,t desc,home::text
), pairs as (
 select tip,h,a,t,b,home->b as hp,away->b as ap
 from latest cross join lateral jsonb_object_keys(home) as b
)
select h,a,tip,t,jsonb_object_agg(b,jsonb_build_array((hp->>'spread')::numeric,(ap->>'spread')::numeric,
 (hp->>'odds')::int,(ap->>'odds')::int, (hp->>'lastUpdatedAt'),(ap->>'lastUpdatedAt'))) as books
from pairs where hp->>'available'='true' and ap->>'available'='true'
group by h,a,tip,t order by tip,h;
