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
 const both=await run(data,{includeAltLines:true,read:async o=>({fetchedAt:now,payload:{data:o.alternates?data.map(q=>({...q,is_main_line:false,line:24.5})):data}})});
 const scoped=normalizeResearch(both.body,league,now);
 assert.equal(scoped.filter(r=>r.lineType==='ALTERNATE'&&r.line===24.5&&r.market===.5).length,2);
 assert.equal(scoped.filter(r=>r.lineType==='MAIN'&&r.line===22.5).length,2);
 assert.equal(await run([data[0],{...data[1],home_team:'Other'}]),null);
 const mismatch=await run([data[0],{...data[1],line:21.5}]);
 assert.ok(normalizeResearch(mismatch.body,league,now).every(r=>r.market===null));
});

import {addBackupHistory} from '../../sharp-service/lib/backup-player-history.js';
import {supplementalEstimate} from '../../sharp-service/research-estimates.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';
test('historical comparisons require both rosters, unique athlete and same-team logs',async()=>{
 const input=()=>({status:200,body:{events:[{startsAt:iso(60000),matchup:{home:{name:'H'},away:{name:'A'}},
  players:[{prop:{playerName:'A Player',period:'game',statID:'points+rebounds'}}]}],
  partialCoverage:true,productionEligible:false}});
 const run=async(duplicate=false,teamId='H')=>{
  const rosters={get:async(_,team)=>({teamName:team,espnTeamId:team,expiresAt:iso(60000),status:'AVAILABLE',
   players:duplicate||team==='H'?[{name:'A Player',espnPlayerID:'42'}]:[]})};
  const history=async()=>({teamId,athlete:'42',asOf:now,productionEligible:false,
   games:Array.from({length:6},(_,i)=>({time:now-10000-i,PTS:20,REB:5,minutes:30}))});
  return (await addBackupHistory(input(),{history,rosters,clock:()=>now})).body.events[0].players[0];
 };
 const player=await run();
 assert.deepEqual(player.playerSample,Array(6).fill(25));
 assert.equal((await run(true)).playerSample,undefined);
 assert.equal((await run(false,'A')).playerSample,undefined);
 const row={...player,sport:'NBA',provider:'SharpAPI',kind:'props',period:'game',matchupIdentityStatus:'UNVERIFIED',
  available:true,priceCheck:{status:'COMPARABLE'},market:.5,freshness:'CURRENT',line:24.5,side:'OVER',startsAt:iso(600000)};
 assert.equal(supplementalEstimate(row,null,now).model,7/8);
 assert.equal(supplementalEstimate({...row,matchupIdentityStatus:'CONFLICT'},null,now).model,undefined);
 assert.equal(supplementalEstimate(row,null,now+300001).model,undefined);
});
test('retry a transient gateway failure once on backup NFL estimates and require identical matchup',async()=>{
 const data=['over','under'].map(selection_type=>({event_id:'test',league:'NFL',sport:'football',
  market_type:'player_passing_yards',selection_type,line:220.5,odds_american:-110,
  player_name:'Test Player',event_start_time:iso(60000),timestamp:iso(-1000),home_team:'Home',away_team:'Away',
  is_live:false,is_main_line:true,sportsbook:'draftkings'}));
 const quotes=await sharpPropBackup({league:'NFL',now,apiKey:'test',read:async()=>({payload:{data},fetchedAt:now})});
 let calls=0;
 const candidate={eventID:'sharpapi:test',playerName:'Test Player',startsAt:iso(60000),statID:'passing_yards',
  side:'over',book:'draftkings',line:220.5,odds:-110,rawIndependentProbability:.56,home:'Home',away:'Away'};
 const loader=createResearchLoader({now:()=>now,fetchImpl:async url=>{
  if(!url.includes('estimates'))return Response.json(quotes.body);
  if(!calls++)return Response.json({},{status:502});
  return Response.json({generatedAt:iso(-1),oddsProvider:'SharpAPI',candidates:[candidate]});
 }});
 await loader.load('NFL','props');
 assert.equal(calls,2);
 assert.equal(loader.state.rows.find(r=>r.side==='OVER').model,.56);
 candidate.away='Other';
 await loader.load('NFL','props');
 assert.ok(loader.state.rows.every(r=>r.model===null));
});
test('same-batch estimates need no separate odds read and never attach at another price',async()=>{
 const data=['over','under'].map(selection_type=>({event_id:'test',league:'NFL',sport:'football',
  market_type:'player_passing_yards',selection_type,line:220.5,odds_american:-110,
  player_name:'Test Player',event_start_time:iso(60000),timestamp:iso(-1000),home_team:'Home',away_team:'Away',
  is_live:false,is_main_line:true,sportsbook:'draftkings'}));
 const {body}=await sharpPropBackup({league:'NFL',now,apiKey:'test',read:async()=>({payload:{data},fetchedAt:now})});
 body.sameBatchEstimates=true;
 const candidate={eventID:'sharpapi:test',playerName:'Test Player',startsAt:iso(60000),statID:'passing_yards',
  side:'over',book:'draftkings',line:220.5,odds:-110,rawIndependentProbability:.56,home:'Home',away:'Away',
  productionEligible:false,productionWeight:0};
 let calls=0;
 const loader=createResearchLoader({now:()=>now,fetchImpl:async()=>{calls++;return Response.json(body);}});
 for(const patch of [{},{odds:-112},{productionEligible:true},{productionWeight:.5},{startsAt:iso(70000)}]){
  body.candidates=[{...candidate,...patch}];
  await loader.load('NFL','props');
  assert.equal(loader.state.rows.find(r=>r.side==='OVER').model,Object.keys(patch).length?null:.56);
 }
 assert.equal(calls,5);
});
