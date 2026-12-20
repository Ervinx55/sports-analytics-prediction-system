import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('private dashboard grants one browser read-only access until logout',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema cron;create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
   create table winner_source_snapshots(fetched_at timestamptz,body jsonb,source_url text);`);
  const dir=new URL('../../supabase/migrations/',import.meta.url);
  for(const name of readdirSync(dir).filter(x=>/^20261219\d+_nba_(spread_shadow_v1|shadow_(scoreboard|automation|dashboard))\.sql$/.test(x)).sort())
   await db.exec(readFileSync(new URL(name,dir),'utf8'));
  const value=async(sql,args=[])=>Object.values((await db.query('select '+sql,args)).rows[0])[0];
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const proof=hash(await value('nba_shadow.issue_viewer_code()'));
  const session=hash('browser');
  assert.equal(await value("has_function_privilege('anon','public.nba_shadow_dashboard_v1(text)','execute')"),false);
  assert.equal(await value("has_function_privilege('service_role','nba_shadow.issue_viewer_code()','execute')"),false);
  await db.exec(`insert into nba_spread_shadow_v1(event_id,tip,phase,recorded_at,home,away,nba_id,selection,entry,price,margin,evidence)
    values ('a','2025-01-02 00:00Z','early','2025-01-01 23:30Z','ATL','ORL','002',-1,4,-110,2,
    '{"productionEligible":false,"private":"never expose"}'); set role service_role;`);
  const read=()=>value("public.nba_shadow_dashboard_v1($1)",[session]);
  const login=()=>value("public.nba_shadow_access_v1('login',$1,$2)",[proof,session]);
  assert.equal(await read(),null);
  assert.equal(await login(),true);
  assert.equal(await login(),false);
  const data=await read();
  assert.equal(data.rows.length,1);
  assert.equal(data.rows[0].grade,'PENDING');
  assert.equal(data.rows[0].units,null);
  assert.ok(!JSON.stringify(data).includes('never expose'));
  await value("public.nba_shadow_access_v1('logout',$1)",[session]);
  assert.equal(await read(),null);
 }finally{await db.close();}
});
