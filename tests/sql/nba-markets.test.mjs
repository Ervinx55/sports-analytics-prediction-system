import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('automatic total and prop capture, final box evidence and private dashboard',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema cron;create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
   create table winner_source_snapshots(source_hash text,fetched_at timestamptz,body jsonb,source_url text);`);
  const dir=new URL('../../supabase/migrations/',import.meta.url);
  for(const name of readdirSync(dir).filter(x=>/^20261219\d+_nba_(spread_shadow_v1|shadow_(scoreboard|automation|dashboard))\.sql$/.test(x)).sort())
   await db.exec(readFileSync(new URL(name,dir),'utf8'));
  await db.exec(`
   create table edge_decision_journal_v1(id bigint,previous_decision_id bigint,sport text,issued_at timestamptz,recorded_at timestamptz,
    starts_at timestamptz,market_scope text,market_type text,player_id text,player_name text,decision text,side text,line numeric,odds int,book text,context jsonb,event_id text);
   create table nba_live_decisions_v1(generation uuid,identity text,starts_at timestamptz,decided_at timestamptz,valid_until timestamptz,payload jsonb);
   create table nba_prop_observations_v1(identity text,payload jsonb);
   create table nba_prop_outcomes_v1(identity text,payload jsonb);
   create table edge_journal_grades_v1(journal_id bigint,actual_value numeric,outcome text,graded_at timestamptz,result_id bigint);
   create schema net;
   create table net._http_response(id bigint,status_code int,content text);
   create function net.http_get(text,timeout_milliseconds int) returns bigint language sql as $$select 1::bigint$$;
  `);
  await db.exec(readFileSync(new URL(readdirSync(dir).find(n=>n.endsWith('_nba_shadow_markets.sql')),dir),'utf8'));
  await db.exec(`
   insert into edge_decision_journal_v1
    select i,null,'NBA',now()-interval '4 hours',now()-interval '4 hours',now()-interval '3 hours','FULL_GAME',m,null,player,d,s,l,-110,'test','{}','401990001'
    from (values (1,'total',null,'WATCH','OVER',210),(2,'total',null,'AVOID','UNDER',210),
    (3,'pra','A B','AVOID','OVER',16),(4,'points','C D','WATCH','UNDER',1),(5,'assists','Unknown','BUY','OVER',3)) v(i,m,player,d,s,l);
   insert into nba_shadow.fixtures(event,slate,tip,away,home,state,points,observed)
    values('401990001',current_date,now()-interval '3 hours','A','B','STATUS_FINAL',214,now());
   select nba_shadow.track_markets();
   select nba_shadow.track_markets();
   insert into nba_shadow.viewer_keys values(repeat('a',64),true,now()+interval '1 hour');
  `);
  const sql=async q=>(await db.query(q)).rows;
  assert.equal((await sql('select count(*)::int n from nba_shadow.calls'))[0].n,5);
  await db.exec(`
   insert into net._http_response select 1,200,jsonb_build_object('header',jsonb_build_object('id',event,'competitions',
    jsonb_build_array(jsonb_build_object('id',event,'date',tip,'status','{"type":{"name":"STATUS_FINAL","completed":true}}'::jsonb,
    'competitors','[{"score":"100"},{"score":"114"}]'::jsonb))),'boxscore',
    '{"players":[{"statistics":[{"labels":["MIN","PTS","REB","AST"],"athletes":[
    {"athlete":{"displayName":"A B"},"stats":["31","9","5","2"],"didNotPlay":false},
    {"athlete":{"displayName":"C D"},"stats":[],"didNotPlay":true}]}]},{}]}'::jsonb)::text from nba_shadow.fixtures;
   select nba_shadow.collect_boxes();
  `);
  assert.deepEqual((await sql('select grade from nba_shadow.market_results order by journal_id')).map(x=>x.grade),['HIT','MISS','PUSH','VOID','PENDING']);
  assert.equal((await sql("select nba_shadow_dashboard_v1('invalid') data"))[0].data,null);
  const rows=(await sql("select nba_shadow_dashboard_v1(repeat('a',64))->'markets' rows"))[0].rows;
  assert.equal(rows.length,5);
  assert.ok(rows.every(r=>!('units' in r)&&!('identity' in r)));
  await db.exec(`
   insert into nba_shadow.fixtures(event,slate,tip,away,home,state,points,observed)
   select 'old'||i,current_date-i,now()-i*interval '1 day','A','B','STATUS_FINAL',220,now() from generate_series(1,5) i;
   insert into nba_shadow.fixtures(event,slate,tip,away,home,state,observed,offer)
   values ('401992002',current_date,now()+interval '30 minutes','A','B','STATUS_SCHEDULED',now(),
   '{"over":{"close":{"line":"o224.5","odds":"-105"}},"under":{"close":{"line":"u224.5","odds":"-115"}}}');
   select nba_shadow.capture_totals(current_date);
   select nba_shadow.capture_totals(current_date);
  `);
  assert.deepEqual(await sql("select side,price from nba_shadow.calls where decision='FORECAST'"),[{side:'UNDER',price:-115}]);
 }finally{await db.close();}
});
