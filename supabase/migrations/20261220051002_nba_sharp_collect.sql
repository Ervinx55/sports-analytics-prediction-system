create table nba_shadow.quote_runs(
 id bigint generated always as identity primary key,
 captured_at timestamptz not null default clock_timestamp(), payload jsonb not null);
create index nba_quote_time on nba_shadow.quote_runs(captured_at);
create table nba_shadow.quote_ticket(
 singleton boolean primary key default true check(singleton), token uuid, issued timestamptz);
insert into nba_shadow.quote_ticket default values;
revoke all on nba_shadow.quote_ticket,nba_shadow.quote_runs from public,anon,authenticated;
create function public.claim_nba_quotes_v1(ticket uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update nba_shadow.quote_ticket set token=null where token=ticket and issued>now()-interval '60 seconds';
 return found;
end $$;
create function public.save_nba_quotes_v1(payload jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 insert into nba_shadow.quote_runs(payload) values ($1);
 delete from nba_shadow.quote_runs where captured_at<now()-interval '45 days';
 return true;
end $$;
create function nba_shadow.collect_quotes(probe boolean default false) returns bigint
language plpgsql security definer set search_path='' as $$
declare ticket uuid; req bigint; last_run nba_shadow.quote_runs%rowtype;
begin
 if not pg_try_advisory_xact_lock(17918021) then return null; end if;
 if exists(select 1 from nba_shadow.quote_ticket where issued>now()-interval '3 minutes') then return null; end if;
 select * into last_run from nba_shadow.quote_runs order by captured_at desc limit 1;
 if last_run.captured_at>now()-(case last_run.payload->>'status'
  when 'HTTP_429' then interval '1 hour' when 'HTTP_401' then interval '6 hours'
  when 'HTTP_403' then interval '6 hours' when 'MISSING_KEY' then interval '6 hours'
  when 'OK' then interval '3 minutes' when 'PARTIAL' then interval '3 minutes'
  else interval '15 minutes' end) then return null; end if;
 if exists(select from public.nba_prop_collector_v1 where (state->>'sgoCooldownUntil')::numeric>extract(epoch from now())*1000) then return null; end if;
 if not probe and not exists(
  select from public.nba_spread_runs_v1 r cross join lateral unnest(r.tips) t
  where r.recorded_at>now()-interval '25 minutes' and t between now()+interval '5 minutes' and now()+interval '85 minutes'
 ) then return null; end if;
 update nba_shadow.quote_ticket set token=gen_random_uuid(),issued=clock_timestamp() returning token into ticket;
 select net.http_post(url:='https://yeoxroijaptomomshdii.supabase.co/functions/v1/nba-sharp-collect',
 headers:=jsonb_build_object('Content-Type','application/json','x-collect-ticket',ticket),
 body:='{}'::jsonb,timeout_milliseconds:=32000) into req;
 return req;
end $$;
revoke all on function nba_shadow.collect_quotes(boolean), public.claim_nba_quotes_v1(uuid), public.save_nba_quotes_v1(jsonb) from public,anon,authenticated;
grant execute on function public.claim_nba_quotes_v1(uuid),public.save_nba_quotes_v1(jsonb) to service_role;
create function public.nba_collected_pairs_v1() returns jsonb
language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(e order by r.captured_at),'[]'::jsonb)
 from nba_shadow.quote_runs r cross join lateral jsonb_array_elements(r.payload->'rows') e
 where captured_at between now()-interval '24 hours' and now()
 and (e->>'tip')::timestamptz between now() and now()+interval '65 minutes'
 and (e->>'t')::timestamptz <= (e->>'tip')::timestamptz-interval '5 minutes'
 and e->'books'<>'{}'::jsonb
$$;
revoke all on function public.nba_collected_pairs_v1() from public,anon,authenticated;
grant execute on function public.nba_collected_pairs_v1() to service_role;
CREATE OR REPLACE FUNCTION public.nba_shadow_pairs_v1()
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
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
 ) select coalesce(jsonb_agg(consolidated),'[]'::jsonb) || public.nba_collected_pairs_v1() from consolidated
$function$
;
select cron.schedule('nba-sharp-collect-v1','*/5 * * * *','select nba_shadow.collect_quotes()');
