-- Read-only export. Run in date chunks, concatenate JSON rows without headers.
-- Parameter $1 is inclusive and $2 exclusive, both UTC tip timestamps.
with snapshots as materialized (
 select fetched_at,(body->>'rawText')::jsonb->'data' as events
 from public.winner_source_snapshots
 where source_url like '%sportsgameodds%' and source_url ilike '%nba%'
 and fetched_at >= $1::timestamptz - interval '24 hours' and fetched_at < $2::timestamptz
), quotes as (
 select fetched_at as t, (e#>>'{status,startsAt}')::timestamptz as tip,
 e#>>'{teams,home,names,short}' as h,e#>>'{teams,away,names,short}' as a,
 e#>'{odds,points-home-game-sp-home,byBookmaker,pinnacle}' as hp,
 e#>'{odds,points-away-game-sp-away,byBookmaker,pinnacle}' as ap
 from snapshots cross join lateral jsonb_array_elements(events) e
 where e->>'leagueID'='NBA' and coalesce(e#>>'{status,started}','false')='false'
), paired as (
 select tip,h,a,t,(hp->>'spread')::numeric as line,(ap->>'spread')::numeric as opposite,(hp->>'odds')::int as ho,(ap->>'odds')::int as ao,
 (hp->>'lastUpdatedAt')::timestamptz as ht,(ap->>'lastUpdatedAt')::timestamptz as atime
 from quotes where tip >= $1::timestamptz and tip < $2::timestamptz
 and hp->>'available'='true' and ap->>'available'='true'
 and t between tip-interval '24 hours' and tip-interval '5 minutes'
), ranked as (
 select *,row_number() over(partition by tip,h,a order by t,ht,atime) as first_n,
 row_number() over(partition by tip,h,a order by t desc,ht desc,atime desc) as last_n
 from paired where ht between t-interval '10 minutes' and t
 and atime between t-interval '10 minutes' and t
 and abs(extract(epoch from ht-atime))<=120
)
select h,a,tip,t,line,opposite,ho,ao,ht,atime from ranked where first_n=1 or last_n=1 order by tip,h,t;
