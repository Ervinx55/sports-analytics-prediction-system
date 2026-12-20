-- Read-only viewer. Only the database owner issues one-use access codes.
create table nba_shadow.viewer_keys (
 digest text primary key check(digest ~ '^[0-9a-f]{64}$'),
 is_session boolean not null,
 expires_at timestamptz not null
);
revoke all on nba_shadow.viewer_keys from public,anon,authenticated,service_role;

create function nba_shadow.issue_viewer_code() returns text
language plpgsql security definer set search_path='' as $$
declare code text := replace(gen_random_uuid()::text,'-','');
begin
 delete from nba_shadow.viewer_keys where expires_at <= now() or not is_session;
 insert into nba_shadow.viewer_keys values (encode(sha256(convert_to(code,'UTF8')),'hex'),false,now()+interval '24 hours');
 return code;
end $$;
revoke all on function nba_shadow.issue_viewer_code() from public,anon,authenticated,service_role;

create function public.nba_shadow_access_v1(action text, proof text, next_hash text default null)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if action='login' and next_hash ~ '^[0-9a-f]{64}$' then
  delete from nba_shadow.viewer_keys where digest=proof and not is_session and expires_at>now();
  if not found then return false; end if;
  insert into nba_shadow.viewer_keys values(next_hash,true,now()+interval '30 days');
  return true;
 elsif action='logout' then
  delete from nba_shadow.viewer_keys where digest=proof and is_session;
  return true;
 end if;
 return false;
end $$;

create function public.nba_shadow_dashboard_v1(proof text) returns jsonb
language plpgsql security definer stable set search_path='' as $$
declare dashboard jsonb;
begin
 if not exists(select from nba_shadow.viewer_keys where digest=proof and is_session and expires_at>now())
 then return null; end if;
 select jsonb_build_object('asOf',now(),
   'worker',(select jsonb_build_object('at',recorded_at,'warning',jsonb_array_length(report->'errors')>0)
             from public.nba_spread_runs_v1 order by recorded_at desc limit 1),
   'rows',coalesce(jsonb_agg(jsonb_build_object(
    'id',g.event_id,'tip',g.tip,'at',g.recorded_at,'phase',g.phase,'home',g.home,'away',g.away,
    'side',g.selection,'model',-g.margin,'homeScore',g.home_score,'awayScore',g.away_score,
    'settled',g.settled_at,'close',g.closing_points,'closePrice',g.closing_price,
    'movement',g.evidence->'agreement','rotation',g.evidence->'rotationCovered',
    'version',g.evidence->>'version','strategy',s.strategy,'book',s.book,
    'line',s.entry,'price',s.price,'clv',s.clv_points,'grade',s.grade,'units',s.units
   ) order by g.tip desc,g.event_id,g.phase,s.strategy),'[]'::jsonb))
 into dashboard from public.nba_spread_grades_v1 g
 join public.nba_spread_shopping_grades_v1 s using(event_id,tip,phase);
 return dashboard;
end $$;
revoke all on function public.nba_shadow_dashboard_v1(text),public.nba_shadow_access_v1(text,text,text) from public,anon,authenticated;
grant execute on function public.nba_shadow_dashboard_v1(text),public.nba_shadow_access_v1(text,text,text) to service_role;
