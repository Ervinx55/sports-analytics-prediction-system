import {test} from 'node:test';
import assert from 'node:assert/strict';
import {labSnapshot} from '../../sharp-service/lib/provider-protection.js';
import {sharpPropBackup,comboKey} from '../../sharp-service/lib/prop-failover.js';
import {pairs} from '../../sharp-service/admin-feed.js';

test('shared cooldown covers concurrent tabs, expiry and upstream failure',async t=>{
 const old=process.env.SUPABASE_SECRET_KEY;
 process.env.SUPABASE_SECRET_KEY='test';
 t.after(()=>{if(old===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=old;});
 let row,locked=false,calls=0;
 t.mock.method(globalThis,'fetch',async (url,init)=>{
  if(url.endsWith('claim_provider_refresh')){
   const available=!locked;locked=true;return Response.json(available);
  }
  if(url.endsWith('release_provider_refresh')){locked=false;return Response.json(null);}
  if(init.method==='POST'){row=JSON.parse(init.body);return Response.json(null);}
  return Response.json(row?[row]:[]);
 });
 const run=()=>labSnapshot('nba',async()=>({sequence:++calls}));
 const results=await Promise.all([run(),run()]);
 assert.equal(calls,1);
 assert.ok(results.some(d=>d.sequence===1));
 assert.equal((await run()).sequence,1);
 assert.equal(Date.parse(row.expires_at)-Date.parse(row.fetched_at),300000);
 row.expires_at=new Date(0).toISOString();
 await assert.rejects(labSnapshot('nba',async()=>{throw Error('timeout');}));
 assert.equal((await run()).pending,true);
 assert.equal(calls,1);
 row.expires_at=new Date(0).toISOString();
 assert.equal((await run()).sequence,2);
});

test('truncated NBA feed can recover targeted combo pairs without duplicating single stats',async()=>{
 const now=Date.now();
 const quote=market_type=>['over','under'].map(selection_type=>({
  market_type,selection_type,is_main_line:true,league:'NBA',sport:'basketball',is_live:false,
  sportsbook:'draftkings',line:30.5,odds_american:-110,timestamp:new Date(now).toISOString(),
  home_team:'Boston Celtics',away_team:'Miami Heat',player_name:'Test Player',
  event_id:'e',event_start_time:new Date(now+3600000).toISOString()
 }));
 let calls=0;
 const result=await sharpPropBackup({league:'NBA',apiKey:'test',now,read:async options=>{
  calls++;
  if(calls===2){assert.equal(options.maxPages,2);assert.ok(!options.market.split(',').includes('player_points'));}
  return {fetchedAt:now,payload:{pagination:{truncated:true},data:calls===1?quote('player_points'):
   [...quote('player_points'),...quote('player_points_rebounds_assists')]}};
 }});
 assert.deepEqual(pairs(result.body,'NBA',now).map(r=>r.market).sort(),['PRA','PTS']);
 assert.equal(calls,2);
 assert.equal(result.body.partialCoverage,true);
});

test('combo IDs accept exact components and reject unrelated markets',()=>{
 assert.equal(comboKey('player_pts_rebs_asts'),'player_points_rebounds_assists');
 assert.equal(comboKey('Player Assists + Points'),'player_points_assists');
 for(const key of ['player_points','team_points_assists','player_points_rebounds_1h','points_points','double_double'])
  assert.equal(comboKey(key),null);
});
