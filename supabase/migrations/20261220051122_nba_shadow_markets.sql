-- Private shadow ledger. Never writes to the public pick or wager pipeline.
create table nba_shadow.fixtures (
 event text primary key, slate date not null, tip timestamptz not null,
 away text not null, home text not null, state text not null,
 points int, observed timestamptz not null, offer jsonb,
 request bigint, requested timestamptz, players jsonb
);
create table nba_shadow.calls (
 key text primary key, journal_id bigint, event text, matchup text, tip timestamptz not null,
 issued timestamptz not null, decision text not null, player text, market text not null,
 side text not null check(side in ('OVER','UNDER')), line numeric not null, price int, book text,
 projection numeric, identity text, check(issued<tip)
);
create index on nba_shadow.calls(tip desc);
create table nba_shadow.market_tick (singleton boolean primary key default true check(singleton), ran timestamptz);
revoke all on nba_shadow.fixtures,nba_shadow.calls,nba_shadow.market_tick from public,anon,authenticated,service_role;

create function nba_shadow.load_board(days date[]) returns void language sql set jit=off set search_path='' as $$
 with latest as materialized (
  select distinct on(d) d,source_hash,fetched_at from public.winner_source_snapshots join unnest(days) as dates(d) on source_url='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates='||to_char(d,'YYYYMMDD')||'&limit=100'
  and fetched_at<=now() order by d,fetched_at desc,source_hash
 ), b as materialized (
  select d,jsonb_build_object('observed',fetched_at,'events',(body->>'rawText')::jsonb->'events') x from latest join public.winner_source_snapshots using(source_hash,fetched_at)
 ),
 events as materialized (select d,(x->>'observed')::timestamptz observed,e,e#>'{competitions,0}' c,
 e#>>'{status,type,name}' state from b,jsonb_array_elements(x->'events') e)
 insert into nba_shadow.fixtures as f(event,slate,tip,away,home,state,points,observed,offer)
 select e->>'id',d,(e->>'date')::timestamptz,a#>>'{team,displayName}',h#>>'{team,displayName}',state,
 case when state='STATUS_FINAL' and e#>>'{status,type,completed}'='true'
 and (a->>'score')::int between 1 and 250 and (h->>'score')::int between 1 and 250 and a->>'score'<>h->>'score'
 then (a->>'score')::int+(h->>'score')::int end,observed,
 (select o->'total' from jsonb_array_elements(c->'odds') o where o#>>'{provider,id}'='100' limit 1)
 from events,jsonb_array_elements(c->'competitors') a,jsonb_array_elements(c->'competitors') h
 where a->>'homeAway'='away' and h->>'homeAway'='home' and e->>'id' ~ '^[0-9]+$'
 and e#>>'{season,type}'='2' and state is not null
 on conflict(event) do update set tip=excluded.tip,state=excluded.state,points=excluded.points,
 observed=excluded.observed,offer=excluded.offer,slate=excluded.slate
 where excluded.observed>f.observed and excluded.home=f.home and excluded.away=f.away
$$;

-- Same 24 ridge iterations and seven-game shrinkage as fitTotals.
create function nba_shadow.total_fit(d date) returns jsonb language plpgsql stable set search_path='' as $$
declare effects jsonb:='{}'; league numeric;
begin
 select avg(points) into league from nba_shadow.fixtures where slate>=d-21 and slate<d and points is not null;
 if league is null then return null; end if;
 for k in 1..24 loop
  select jsonb_object_agg(team,v) into effects from (
   select team,avg(pts)*count(*)/(count(*)+7) v from (
    select team,points-league-coalesce((effects->>opp)::numeric,0) pts
    from nba_shadow.fixtures f cross join lateral (values(f.home,f.away),(f.away,f.home)) t(team,opp)
    where slate>=d-21 and slate<d and points is not null
   ) games group by team
  ) grouped;
 end loop;
 return effects||jsonb_build_object('league',league);
end $$;

create function nba_shadow.capture_totals(d date) returns void language plpgsql set search_path='' as $$
declare fit jsonb;
begin
 if not exists(select from nba_shadow.fixtures where slate=d and state='STATUS_SCHEDULED'
   and tip-now() between interval '5 minutes' and interval '60 minutes') then return; end if;
 fit:=nba_shadow.total_fit(d);
 insert into nba_shadow.calls(key,event,matchup,tip,issued,decision,market,side,line,price,book,projection)
 select 'ridge:'||event||':'||extract(epoch from tip),event,away||' at '||home,tip,clock_timestamp(),
 'FORECAST','total',case when model>l then 'OVER' else 'UNDER' end,l,
 case when model>l then po else pu end,'draftkings',model
 from nba_shadow.fixtures f cross join lateral (select
  round((fit->>'league')::numeric+(fit->>home)::numeric+(fit->>away)::numeric,2) model,
  case when offer#>>'{over,close,line}' ~ '^o[0-9]{3}([.]5)?$' then substr(offer#>>'{over,close,line}',2)::numeric end l,
  case when offer#>>'{over,close,odds}' ~ '^[+-]1[0-9]{2}$' then (offer#>>'{over,close,odds}')::int end po,
  case when offer#>>'{under,close,odds}' ~ '^[+-]1[0-9]{2}$' then (offer#>>'{under,close,odds}')::int end pu
 ) q
 where slate=d and state='STATUS_SCHEDULED' and tip-now() between interval '5 minutes' and interval '60 minutes'
 and observed between now()-interval '10 minutes' and now() and model<>l and l between 120 and 350
 and offer#>>'{under,close,line}'='u'||l::text and abs(po)<=125 and abs(pu)<=125
 and (select count(*) from nba_shadow.fixtures g where g.points is not null and g.slate between d-21 and d-1 and f.home in(g.home,g.away))>=4
 and (select count(*) from nba_shadow.fixtures g where g.points is not null and g.slate between d-21 and d-1 and f.away in(g.home,g.away))>=4
 on conflict do nothing;
end $$;

-- Keep every issued review, including later changes to the same line.
create function nba_shadow.capture_reviews(since_time timestamptz) returns void language sql set search_path='' as $$
 insert into nba_shadow.calls(key,journal_id,event,matchup,tip,issued,decision,player,market,side,line,price,book,identity)
 select 'journal:'||j.id,j.id,case when j.event_id ~ '^(espn:)?[0-9]{9}$' then replace(j.event_id,'espn:','') end,
 coalesce(j.context#>>'{publication,matchup}',p.context#>>'{publication,matchup}'),j.starts_at,j.issued_at,
 j.decision,coalesce(j.player_name,p.player_name,j.player_id),j.market_type,upper(j.side),j.line,j.odds,j.book,j.context->>'identity'
 from public.edge_decision_journal_v1 j left join public.edge_decision_journal_v1 p on p.id=j.previous_decision_id
 where j.sport='NBA' and j.issued_at>=since_time and j.issued_at<j.starts_at and j.recorded_at<j.starts_at
 and j.market_scope='FULL_GAME' and (j.market_type='total' or j.player_id is not null or j.player_name is not null)
 and j.decision in ('BUY','WATCH','AVOID') and upper(j.side) in ('OVER','UNDER') and j.line is not null
 on conflict do nothing
$$;

-- The live board labels unanimous PASS quotes AVOID. Collapse unchanged
-- polls per exact side, book and line. Never promote raw PLAY to BUY.
create function nba_shadow.capture_live(t timestamptz) returns void language sql set search_path='' as $$
 with active as (
 select generation,identity,starts_at,decided_at,payload p from public.nba_live_decisions_v1
 where starts_at between t-interval '1 day' and now()+interval '7 days'
 and decided_at>=t and decided_at<starts_at and valid_until>decided_at and decided_at<=now()
 ), groups as (
 select generation,starts_at,max(decided_at) issued,min(identity) ident,
 (array_agg(p order by decided_at desc))[1] item
 from active group by generation,starts_at,p->>'eventID',p->>'playerID',p->>'market',p->>'side',p->>'line',p->>'book'
 having bool_and(coalesce(p->>'status','')='PASS') and count(distinct p->>'odds')=1
 and count(distinct p->>'oppositeOdds')<=1 and bool_and(coalesce(p->>'available','true')='true')
 )
 insert into nba_shadow.calls(key,tip,issued,decision,player,market,side,line,price,book,identity)
 select 'live:'||jsonb_build_array(item->>'eventID',extract(epoch from starts_at),item->>'playerID',
 item->>'market',item->>'side',item->>'line',item->>'book')::text,
 starts_at,issued,'AVOID',initcap(replace(regexp_replace(item->>'playerID','_[0-9]+_NBA$',''),'_',' ')),
 item->>'market',item->>'side',(item->>'line')::numeric,(item->>'odds')::int,item->>'book',ident
 from groups where item->>'side' in ('OVER','UNDER') and item->>'line' ~ '^[0-9]+([.][0-9]+)?$'
 and item->>'odds' ~ '^[+-]?[0-9]{3,6}$' and item->>'market' is not null and item->>'playerID' is not null
 and item->>'eventID' is not null and item->>'book' is not null and coalesce(item->>'marketScope','FULL_GAME')='FULL_GAME'
 order by issued on conflict do nothing
$$;

create function nba_shadow.norm(s text) returns text language sql immutable strict set search_path='' as $$
 select regexp_replace(lower(translate(replace(s,'LA Clippers','Los Angeles Clippers'),'ćčšžņģāūēóíáéüöñ','ccszngaueoiaeuon')),'[^a-z0-9]','','g')
$$;
create function nba_shadow.bind_events() returns void language sql set search_path='' as $$
 update nba_shadow.calls c set event=m.ev from (
  select r.key,min(f.event) ev from nba_shadow.calls r
  left join public.nba_prop_observations_v1 o on o.identity=r.identity
  join nba_shadow.fixtures f on f.tip=r.tip and (
    nba_shadow.norm(replace(r.matchup,'@',' at '))=nba_shadow.norm(f.away||' at '||f.home)
    or nba_shadow.norm(replace(r.matchup,'@',' at '))=nba_shadow.norm(
      regexp_replace(f.away,' (Trail Blazers|[^ ]+)$','')||' at '||regexp_replace(f.home,' (Trail Blazers|[^ ]+)$',''))
    or (r.matchup is null and
      nba_shadow.norm(o.payload#>>'{context,teamId}') in (nba_shadow.norm(f.home)||'nba',nba_shadow.norm(f.away)||'nba')
      and nba_shadow.norm(o.payload#>>'{context,opponentTeamId}') in (nba_shadow.norm(f.home)||'nba',nba_shadow.norm(f.away)||'nba')
      and o.payload#>>'{context,teamId}'<>o.payload#>>'{context,opponentTeamId}'))
  where r.event is null group by r.key having count(*)=1
 ) m where c.key=m.key
$$;

-- Match by ESPN event, scheduled tip and final score before accepting player stats.
create function nba_shadow.read_box(doc jsonb, game text, start_time timestamptz, score int)
returns jsonb language sql stable set search_path='' as $$
 with blocks as (
 select s from jsonb_array_elements(doc#>'{boxscore,players}') team,
 jsonb_array_elements(team->'statistics') s
 where doc#>>'{header,id}'=game and doc#>>'{header,competitions,0,id}'=game
 and (doc#>>'{header,competitions,0,date}')::timestamptz=start_time
 and doc#>>'{header,competitions,0,status,type,name}'='STATUS_FINAL'
 and doc#>>'{header,competitions,0,status,type,completed}'='true'
 and (doc#>>'{header,competitions,0,competitors,0,score}')::int+
     (doc#>>'{header,competitions,0,competitors,1,score}')::int=score
 and jsonb_array_length(doc#>'{boxscore,players}')=2 and s->'labels' ?& array['PTS','MIN','REB','AST']
 ), stats as (
 select nba_shadow.norm(a#>>'{athlete,displayName}') name,
 jsonb_build_object('dnp',a->'didNotPlay')||
 coalesce((select jsonb_object_agg(label,split_part(a->'stats'->>(i::int-1),'-',1)::int)
 from jsonb_array_elements_text(s->'labels') with ordinality l(label,i)
 where label in ('PTS','REB','AST','STL','BLK','TO','3PT','FT','FG','OREB','DREB')
 and (a->'stats'->>(i::int-1)) ~ '^[0-9]{1,3}(-[0-9]{1,3})?$'),'{}') val
 from blocks,jsonb_array_elements(s->'athletes') a where a#>>'{athlete,displayName}' is not null
 ) select jsonb_object_agg(name,val) from (select name,(array_agg(val))[1] val from stats group by name having count(*)=1) x
$$;

create function nba_shadow.stat(box jsonb,market text) returns int language sql immutable strict set search_path='' as $$
 select case lower(market)
 when 'points' then pts when 'rebounds' then reb when 'assists' then ast
 when 'points_assists' then pts+ast when 'points_rebounds' then pts+reb when 'rebounds_assists' then reb+ast
 when 'points_rebounds_assists' then pts+reb+ast when 'pra' then pts+reb+ast
 when 'steals' then stl when 'blocks' then blk when 'blocks_steals' then blk+stl when 'steals_blocks' then blk+stl
 when 'turnovers' then (box->>'TO')::int when 'free_throws_made' then (box->>'FT')::int
 when 'field_goals_made' then (box->>'FG')::int when 'offensive_rebounds' then (box->>'OREB')::int
 when 'defensive_rebounds' then (box->>'DREB')::int
 when 'three_point_field_goals_made' then threes when 'three_pointers_made' then threes when 'three_pointers' then threes when 'threes' then threes
 when 'threepointersmade' then threes when 'threes_made' then threes when '3pm' then threes end
 from (select (box->>'PTS')::int pts,(box->>'REB')::int reb,(box->>'AST')::int ast,
 (box->>'STL')::int stl,(box->>'BLK')::int blk,(box->>'3PT')::int threes) s where box->>'dnp'='false'
$$;

create function nba_shadow.collect_boxes() returns void language plpgsql set search_path='' as $$
declare g record; doc jsonb;
begin
 for g in select * from nba_shadow.fixtures f where points is not null and players is null
 and exists(select from nba_shadow.calls c where c.event=f.event and c.tip=f.tip and c.market<>'total')
 and f.event ~ '^[0-9]+$' order by requested nulls first limit 12 loop
  begin
   if g.request is not null then
    select content::jsonb into doc from net._http_response where id=g.request and status_code=200;
    if doc is not null then
     update nba_shadow.fixtures set players=nba_shadow.read_box(doc,g.event,g.tip,g.points),request=null where event=g.event;
    end if;
   end if;
  exception when others then raise warning 'Box rejected for %',g.event;
  end;
  if g.requested is null or g.requested<now()-interval '30 minutes' then
   update nba_shadow.fixtures set request=net.http_get(
    'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event='||g.event,
    timeout_milliseconds:=10000),requested=now() where event=g.event and players is null;
  end if;
 end loop;
end $$;

create function nba_shadow.track_markets() returns void language plpgsql set jit=off set search_path='' as $$
declare today date:=(now() at time zone 'America/New_York')::date; last_tick timestamptz;
begin
 if not pg_try_advisory_xact_lock(91272046) then return; end if;
 select ran into last_tick from nba_shadow.market_tick;
 perform nba_shadow.capture_reviews(coalesce(last_tick-interval '1 day',now()-interval '30 days'));
 perform nba_shadow.capture_live(coalesce(last_tick-interval '15 minutes',now()-interval '1 day'));
 perform nba_shadow.load_board(array(select generate_series(case when last_tick is null then today-30 else today-1 end,today+1,interval '1 day')::date
 union select distinct slate from nba_shadow.fixtures f where points is null and slate<today-1
 and state not in ('STATUS_POSTPONED','STATUS_CANCELED','STATUS_CANCELLED')
 and exists(select from nba_shadow.calls c where c.event=f.event and c.tip=f.tip)
 ));
 perform nba_shadow.capture_totals(today);
 perform nba_shadow.bind_events();
 perform nba_shadow.collect_boxes();
 insert into nba_shadow.market_tick(ran) values(now()) on conflict(singleton) do update set ran=excluded.ran;
end $$;

create view nba_shadow.market_results as
with evidence as (
 select c.*,coalesce(c.matchup,f.away||' at '||f.home) game,
 case when f.tip<>c.tip or f.state in ('STATUS_POSTPONED','STATUS_CANCELED','STATUS_CANCELLED') then true
 when official.outcome is not null then official.outcome='VOID'
 else coalesce(box->>'dnp'='true',false) or coalesce(o.payload->>'outcome'='VOID',false) end voided,
 coalesce(official.actual_value,case when c.market='total' then f.points
 else coalesce(nba_shadow.stat(box,c.market),case when o.payload->>'actual' ~ '^[0-9]+$'
 and o.payload->>'outcome' in ('WIN','LOSS','PUSH') then (o.payload->>'actual')::int end) end) result
 from nba_shadow.calls c left join nba_shadow.fixtures f on f.event=c.event
 left join lateral (select f.players->nba_shadow.norm(c.player) box) b on true
 left join public.nba_prop_outcomes_v1 o on o.identity=c.identity and (o.payload->>'officialStartAt')::timestamptz=c.tip
 left join lateral (select actual_value,outcome from public.edge_journal_grades_v1 where journal_id=c.journal_id
 order by graded_at desc,result_id desc limit 1) official on true
)
select *,case when not voided then result end actual,
 case when voided then 'VOID' when result is null then 'PENDING' when result=line then 'PUSH'
 when (side='OVER')=(result>line) then 'HIT' else 'MISS' end grade from evidence;

-- The existing session gate remains the only reader.
alter function public.nba_shadow_dashboard_v1(text) rename to nba_spread_dashboard_v1;
revoke all on function public.nba_spread_dashboard_v1(text) from public,anon,authenticated,service_role;
create function public.nba_shadow_dashboard_v1(proof text) returns jsonb
language plpgsql security definer stable set search_path='' as $$
declare data jsonb:=public.nba_spread_dashboard_v1(proof);
begin
 if data is null then return null; end if;
 return data||jsonb_build_object('marketTick',(select ran from nba_shadow.market_tick),
 'markets',coalesce((select jsonb_agg(jsonb_build_object(
 'tip',tip,'at',issued,'decision',decision,'game',game,'player',player,'market',market,'side',side,
 'line',line,'price',price,'book',book,'projection',projection,'actual',actual,'grade',grade,
 'source',case when key like 'live:%' then 'Live pass' when key like 'ridge:%' then 'Total model' else 'Review' end)
 order by tip desc,issued desc,key) from nba_shadow.market_results where tip>=now()-interval '30 days'),'[]'::jsonb));
end $$;
revoke all on function public.nba_shadow_dashboard_v1(text) from public,anon,authenticated;
grant execute on function public.nba_shadow_dashboard_v1(text) to service_role;
revoke all on nba_shadow.market_results from public,anon,authenticated,service_role;
revoke execute on function nba_shadow.load_board(date[]),nba_shadow.total_fit(date),nba_shadow.capture_totals(date),nba_shadow.capture_reviews(timestamptz),nba_shadow.capture_live(timestamptz),nba_shadow.norm(text),nba_shadow.bind_events(),nba_shadow.read_box(jsonb,text,timestamptz,int),nba_shadow.stat(jsonb,text),nba_shadow.collect_boxes(),nba_shadow.track_markets() from public,anon,authenticated,service_role;
select cron.schedule('nba-shadow-markets-v1','4,9,14,19,24,29,34,39,44,49,54,59 * * * *','select nba_shadow.track_markets()');
