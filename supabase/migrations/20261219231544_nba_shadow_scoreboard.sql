create function public.nba_shadow_board_v1(slate date) returns jsonb
language sql security invoker set search_path='' as $$
 select jsonb_build_object('observed',fetched_at,'events',(body->>'rawText')::jsonb->'events')
 from public.winner_source_snapshots
 where source_url='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates='||to_char(slate,'YYYYMMDD')||'&limit=100'
 and fetched_at<=now()
 order by fetched_at desc limit 1
$$;
revoke all on function public.nba_shadow_board_v1(date) from public,anon,authenticated;
grant execute on function public.nba_shadow_board_v1(date) to service_role;
