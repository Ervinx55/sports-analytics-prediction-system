import test from 'node:test';
import assert from 'node:assert/strict';
import {sharpPropBackup} from '../../sharp-service/lib/prop-failover.js';
import {normalizeResearch} from '../../sharp-service/research-data.js';
const now=Date.now(),iso=d=>new Date(now+d).toISOString();
for(const league of ['NBA','NFL'])test(league+' backup pairs only exact current sportsbook prices',async()=>{
 const data=['over','under'].map(selection_type=>({event_id:'e1',league,sport:league==='NBA'?'basketball':'football',
  market_type:league==='NBA'?'player_points':'player_passing_yards',selection_type,line:22.5,odds_american:-110,
  player_name:'Test Player',event_start_time:iso(60000),timestamp:iso(-1000),home_team:'Home',away_team:'Away',
  is_live:false,is_main_line:true,sportsbook:'draftkings'}));
 const run=(rows=data,options={})=>sharpPropBackup({league,now,apiKey:'test',read:async()=>({payload:{data:rows},fetchedAt:now}),...options});
 const b=await run();
 assert.equal(b.body.productionEligible,false);
 const rows=normalizeResearch(b.body,league,now);
 assert.equal(rows.length,2);
 assert.ok(rows.every(r=>r.model===null&&r.market===.5));
 for(const patch of [{is_live:true},{period:'1h'},{is_main_line:false},{timestamp:iso(-300001)},{market_ref:{label:'1st half'}},{market_type:'other'}])
  assert.equal(await run(data.map(q=>({...q,...patch}))),null);
 assert.equal(await run(data,{period:'1h'}),null);
 assert.equal(await run(data,{includeAltLines:true}),null);
 assert.equal(await run([data[0],{...data[1],home_team:'Other'}]),null);
 const mismatch=await run([data[0],{...data[1],line:21.5}]);
 assert.ok(normalizeResearch(mismatch.body,league,now).every(r=>r.market===null));
});
