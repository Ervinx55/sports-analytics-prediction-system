import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyMlbWindow} from '../../sharp-service/lib/mlb-window.js';
import {addBackupHistory} from '../../sharp-service/lib/backup-player-history.js';
import {recoverNflHistory} from '../../sharp-service/lib/prop-recovery.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';
import {supplementalEstimate,conflictingStart} from '../../sharp-service/research-estimates.js';

const now=Date.parse('2026-12-27T19:00Z'),iso=n=>new Date(now+n).toISOString();
test('empty MLB window requires explicit schedule evidence',async()=>{
 const check=data=>emptyMlbWindow(iso(0),iso(48*3600000),now,async()=>({ok:true,json:async()=>data}));
 assert.equal(await check({totalGames:0,totalItems:0,dates:[]}),true);
 for(const data of [{},{totalGames:0},{totalGames:1,totalItems:1,dates:[]}])assert.equal(await check(data),false);
});
test('game provider throttling backs off and recovers without a manual refresh',async()=>{
 let time=now,calls=0;
 const loader=createResearchLoader({now:()=>time,fetchImpl:async()=>({ok:true,json:async()=>++calls===1?
  {unavailableLeagues:[{league:'MLB'}],providerFailures:[{league:'MLB',status:429}]}:
  {events:[],emptySchedule:true,source:'MLB schedule',fetchedAt:iso(300000)}})});
 await loader.load('MLB','games');
 time+=299999;await loader.refreshDue();assert.equal(calls,1);
 time++;await loader.refreshDue();assert.equal(loader.state.emptySchedule,true);
});
const team=(side,players)=>({status:'AVAILABLE',espnTeamId:side,teamName:side,expiresAt:iso(60000),players});
const event=name=>({eventID:'E',startsAt:iso(7200000),matchup:{home:{name:'H'},away:{name:'A'}},players:[{prop:{playerName:name,period:'game',statID:'points'}}]});
test('NBA suffix matching cannot choose between two active names',async()=>{
 for(const ambiguous of [true,false]){
  const e=event('Jabari Smith');
  const rosters={get:(_,s)=>team(s,s==='H'?[{name:'Jabari Smith Jr.',espnPlayerID:'1'}]:ambiguous?[{name:'Jabari Smith',espnPlayerID:'2'}]:[])};
  let calls=0;
  await addBackupHistory({status:200,body:{events:[e],productionEligible:false,partialCoverage:true}},{rosters,clock:()=>now,history:async()=>{calls++;return null;}});
  assert.equal(calls,ambiguous?0:1);
 }
});
test('Cameron Ward backup log requires the correct roster identity',async()=>{
 for(const id of ['4688380','999']){
  const e=event('Cameron Ward');e.players[0].prop.statID='passing_yards';
  const rosters={get:(_,s)=>team(s,s==='H'?[{displayName:'Cam Ward',espnPlayerID:id}]:[])};
  const events=Array.from({length:6},(_,i)=>({eventId:String(i),stats:['205']}));
  const log={names:['passingYards'],filters:[{name:'season',value:2026}],seasonTypes:[{displayName:'2026 Regular Season',categories:[{events}]}],
   events:Object.fromEntries(events.map(({eventId:id})=>[id,{id,team:{id:'H'},gameDate:iso(-1000*(1+Number(id))),leagueAbbreviation:'NFL',gameResult:'W'}]))};
  await recoverNflHistory([e],[],2026,{now,rosters,read:async()=>({ok:true,json:async()=>log})});
  assert.equal(e.players[0].playerSample?.length,id==='4688380'?6:undefined);
 }
});
test('CFB abbreviations require matching IDs, teams and time',()=>{
 const row={kind:'games',sport:'NCAAF',period:'game',available:true,freshness:'CURRENT',market:.5,model:null,priceCheck:{status:'COMPARABLE'},startsAt:iso(60000),home:'Virginia Tech',away:'Army',side:'OVER',marketType:'total',line:45.5};
 const games=Array.from({length:12},(_,i)=>({id:String(i),time:now-1000*(i+1),home:i%2?'259':'349',away:'123',game:[28,21]}));
 for(const home of ['259','99']){
  const target={id:'target',time:now+60000,home,away:'349',homeName:'Virginia Tech Hokies',awayName:'Army Black Knights'};
  const result=supplementalEstimate(row,{league:'NCAAF',productionEligible:false,generatedAt:iso(0),games:[target,...games]},now);
  assert.equal(result.model,home==='259'?13/14:null);
 }
});
test('a scoreboard time conflict cannot attach estimates and clears on correction',()=>{
 const row={kind:'games',sport:'NHL',period:'game',available:true,freshness:'CURRENT',market:.5,model:null,priceCheck:{status:'COMPARABLE'},startsAt:iso(60000),home:'MTL Canadiens',away:'Dallas Stars',side:'OVER',marketType:'total',line:5.5};
 const game={time:now+3660000,home:'10',homeName:'Montreal Canadiens',away:'9',awayName:'Dallas Stars'};
 const scores={league:'NHL',generatedAt:iso(0),productionEligible:false,games:[game]};
 assert.equal(conflictingStart(row,scores,now),true);
 assert.equal(supplementalEstimate(row,scores,now).model,null);
 assert.equal(conflictingStart({...row,startsAt:iso(3660000)},scores,now),false);
 assert.equal(conflictingStart(row,{...scores,games:[{...game,home:'99'}]},now),false);
});
