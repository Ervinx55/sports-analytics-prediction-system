import test from 'node:test';
import assert from 'node:assert/strict';
import {sharpPropBackup,recoverPropQuotes} from '../../sharp-service/lib/prop-failover.js';
import {researchPropsResponse} from '../../sharp-service/lib/nba-research-props.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';
import {rankEdges} from '../../sharp-service/board-edges.js';
import {playContext} from '../../sharp-service/play-context.js';
const now=Date.parse('2026-12-29T14:00:00Z'),day=86400000,iso=t=>new Date(t).toISOString();
const quote={league:'nfl',sport:'football',event_id:'e',home_team:'Buffalo Bills',away_team:'Miami Dolphins',
 event_start_time:iso(now+5*day),timestamp:iso(now-30000),is_live:false,is_main_line:true,
 player_name:'Sample Receiver',market_type:'player_receptions',sportsbook:'draftkings',odds_american:-110,line:3.5};
const backup=(patch={})=>sharpPropBackup({league:'NFL',now,apiKey:'fixture',
 read:async()=>({fetchedAt:now,payload:{data:['over','under'].map(selection_type=>({...quote,selection_type,...patch}))}})});
test('Tuesday NFL feed includes Sunday, rejects expired or out-of-window lines',async()=>{
 const data=(await backup()).body;
 assert.equal(data.events.length,1);
 assert.equal(await backup({timestamp:iso(now-301000)}),null);
 assert.equal(await backup({event_start_time:iso(now+8*day)}),null);
 assert.equal(await backup({event_start_time:iso(now)}),null);
 const event=data.events[0];
 event.weatherRisk={label:'Indoor · No outdoor penalty',hold:false};
 data.sameBatchEstimates=true;
 data.candidates=[{eventID:event.eventID,startsAt:event.startsAt,away:quote.away_team,home:quote.home_team,playerName:quote.player_name,
  statID:'receiving_receptions',book:'draftkings',side:'over',line:3.5,odds:-110,updatedAt:quote.timestamp,rawIndependentProbability:.61,
  reason:'Projected receptions · 4.5 vs line 3.5.',productionEligible:false,productionWeight:0}];
 const loader=createResearchLoader({now:()=>now,fetchImpl:async()=>({ok:true,json:async()=>data})});
 await loader.load('NFL','props');
 const [top]=rankEdges({state:loader.state},'NFL',now);
 assert.equal(top.r.model,.61);
 assert.equal(top.r.market,.5);
 assert.match(playContext(top.r).why,/4.5/);
 assert.match(playContext(top.r).risk,/workload/);
});
test('game and primary prop windows agree without extending NBA lookahead',async()=>{
 for(const league of ['NBA','NFL']){
  const check=url=>{
   const q=new URL(url,'https://fixture.test').searchParams;
   assert.equal(Date.parse(q.get('startsBefore'))-Date.parse(q.get('startsAfter')),day*(league==='NFL'?7:2));
  };
  let game,prop;
  await researchPropsResponse({league,now,key:'fixture',optimize:async()=>({effectiveLimit:16}),
   fetchPage:async({url})=>{prop=url;return {payload:{success:true,data:[]},fetchedAt:now}}});
  const loader=createResearchLoader({now:()=>now,fetchImpl:async url=>{
   if(url.startsWith('/api/board?'))game=url;
   return {ok:true,json:async()=>({events:[]})};
  }});
  await loader.load(league,'games');
  check(game);check(prop);
 }
});
test('back off for the full NFL provider retry interval',async()=>{
 let time=now,calls=0;
 const error=await recoverPropQuotes({status:503,body:{}},{league:'NFL',apiKey:'fixture',read:async()=>{throw {status:429,retryAfter:600}}});
 const loader=createResearchLoader({now:()=>time,fetchImpl:async()=>{calls++;return {ok:false,status:503,json:async()=>error.body}}});
 await loader.load('NFL','props');
 time+=599999;await loader.refreshDue();assert.equal(calls,1);
 time++;await loader.refreshDue();assert.equal(calls,2);
});
