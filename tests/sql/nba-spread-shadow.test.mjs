import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('private NBA ledger, write-once horizons, independent settlement and CLV',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema cron;
   create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
   create table winner_source_snapshots(fetched_at timestamptz,body jsonb,source_url text);`);
  for(const file of ['20261219231429_nba_spread_shadow_v1','20261219231544_nba_shadow_scoreboard','20261219231700_nba_shadow_automation']){
   await db.exec(readFileSync(new URL('../../supabase/migrations/'+file+'.sql',import.meta.url),'utf8'));
  }
  const one=async sql=>(await db.query(sql)).rows[0];
  const rights=await one(`select has_table_privilege('anon','nba_spread_grades_v1','SELECT') as exposed,
    has_table_privilege('service_role','nba_spread_shadow_v1','UPDATE') as mutable`);
  assert.deepEqual(rights,{exposed:false,mutable:false});
  const insert=`insert into nba_spread_shadow_v1(event_id,tip,phase,recorded_at,home,away,nba_id,selection,entry,price,margin,evidence)
    values ('a','2025-01-02 00:00Z','pregame','2025-01-01 23:54Z','ATL','ORL','002',-1,4,-110,2,
    '{"productionEligible":false,"shopping":{"best":{"book":"caesars","price":105,"points":4.5}}}')`;
  await db.exec(insert);
  await assert.rejects(db.exec(insert),/duplicate key/i);
  await assert.rejects(db.exec(insert.replace("'a'","'b'").replace('23:54','23:59')),/check constraint/i);
  assert.equal((await one('select grade from nba_spread_grades_v1')).grade,'PENDING');
  await db.exec(`insert into nba_spread_results_v1(event_id,tip,outcome,home_score,away_score)
   select event_id,tip,'FINAL',104,100 from nba_spread_shadow_v1`);
  const push=await one('select grade,units::float8 as units,clv_points from nba_spread_grades_v1');
  assert.deepEqual(push,{grade:'PUSH',units:0,clv_points:null});
  assert.equal((await one("select units::float8 from nba_spread_shopping_grades_v1 where strategy='best'")).units,1.05);
  await db.exec(`insert into nba_spread_closes_v1(event_id,tip,home_line,home_price,away_price)
    select event_id,tip,-3,-108,-112 from nba_spread_shadow_v1`);
  assert.deepEqual(await one('select clv_points::float8,closing_price from nba_spread_grades_v1'),{clv_points:1,closing_price:-112});
  for(const [id,score,grade] of [['b',103,'WIN'],['c',106,'LOSS'],['d',null,'VOID']]){
   await db.exec(insert.replace("'a'","'"+id+"'"));
   await db.exec(`insert into nba_spread_results_v1(event_id,tip,outcome,home_score,away_score)
    values ('${id}','2025-01-02 00:00Z','${score?'FINAL':'VOID'}',${score},100)`);
   const row=await one("select grade,units::float8 from nba_spread_grades_v1 where event_id='"+id+"'");
   assert.equal(row.grade,grade);
   assert.equal(row.units,score===103?100/110:score?-1:0);
  }
  assert.equal((await one("select roi_pct::float8 from nba_spread_summary_v1 where strategy='entry'")).roi_pct,-3.03);
 }finally{await db.close();}
});
