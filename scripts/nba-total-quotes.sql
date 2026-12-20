-- Four days per batch. Advance both start dates together. Run with a UTC session.
with dates as (select d::date d from generate_series('2026-11-18'::date,'2026-11-18'::date+3,interval '1 day') d),
games as (select d,e->>'id' id,(e->>'date')::timestamptz tip from dates
cross join lateral jsonb_array_elements(public.nba_shadow_board_v1(d)->'events') e)
select id,tip, f.fetched_at t, o#>>'{over,close,line}' l,o#>>'{under,close,line}' u,o#>>'{over,close,odds}' op,o#>>'{under,close,odds}' up,e#>>'{competitions,0,competitors,0,team,abbreviation}' h,e#>>'{competitions,0,competitors,1,team,abbreviation}' a,e#>>'{competitions,0,competitors,0,homeAway}' side
from games
cross join lateral (select fetched_at,body from winner_source_snapshots where source_url='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates='||to_char(d,'YYYYMMDD')||'&limit=100'
 and fetched_at between tip-interval '30 minutes'
 and tip-interval '5 minutes'
 and recorded_at<tip order by fetched_at desc limit 1) f
cross join lateral jsonb_array_elements((body->>'rawText')::jsonb->'events') e
cross join lateral (select e#>'{competitions,0,odds,0,total}' o) z where e->>'id'=id
 and (e->>'date')::timestamptz=tip
 and e#>>'{competitions,0,odds,0,provider,id}'='100'
 and e#>>'{status,type,state}'='pre';
