import test from 'node:test';
import assert from 'node:assert/strict';
import {recentScores,extractGame} from '../../sharp-service/lib/recent-scores.js';
import {confirmNhlStarts} from '../../sharp-service/lib/nhl-schedule.js';
import {supplementalEstimate,reconcileStart} from '../../sharp-service/research-estimates.js';
import {researchQuoteKey} from '../../sharp-service/research-observations.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';

const now=Date.parse('2026-12-27T18:00Z'),time=Date.parse('2026-12-29T00:00Z');
const iso=t=>new Date(t).toISOString();
const row={sport:'NHL',kind:'games',eventID:'fixture',home:'Winnipeg Jets',away:'San Jose Sharks',startsAt:iso(time),
 marketType:'total',period:'game',line:5.5,side:'OVER',player:'Game total',book:'draftkings',
 available:true,freshness:'CURRENT',model:null,market:.5,priceCheck:{status:'COMPARABLE'}};
const date=iso(time+3600000);
const target=extractGame({id:'401893017',date,status:{type:{state:'pre',name:'STATUS_SCHEDULED'}},
 competitions:[{id:'401893017',date,timeValid:true,competitors:[
  {homeAway:'home',team:{id:'28',displayName:row.home}},{homeAway:'away',team:{id:'18',displayName:row.away}}]}]},'NHL',now);
const official={id:2026020624,startTimeUTC:iso(time),gameState:'FUT',gameScheduleState:'OK',
 homeTeam:{id:52,placeName:{default:'Winnipeg'},commonName:{default:'Jets'}},
 awayTeam:{id:28,placeName:{default:'San Jose'},commonName:{default:'Sharks'}}};
const confirm=(games,events)=>confirmNhlStarts(games,{gameWeek:[{games:events}]},now);
const scores=(games,league='NHL')=>({league,games,productionEligible:false,generatedAt:iso(now),missingUpcomingDates:0});
test('league UTC resolves all three Sharks–Jets markets without changing provider identity',()=>{
 const [g]=confirm([target],[official]);
 assert.equal(g.time,time);assert.equal(g.scoreboardTime,target.time);
 const data=scores([g,...Array.from({length:12},(_,i)=>({id:String(i),time:now-(i+1)*86400000,home:i%2?'28':'18',away:'3',game:[4,2]}))]);
 for(const market of [{},{marketType:'spread',line:-1.5,side:'HOME'},{marketType:'moneyline',line:null,side:'AWAY'}]){
  const quote={...row,...market},resolved=reconcileStart(quote,data,now);
  assert.equal(resolved.scheduleSource,'NHL');
  assert.equal(researchQuoteKey(resolved),researchQuoteKey(quote));
  const result=supplementalEstimate(resolved,data,now);
  assert.ok(result.model>0&&result.model<1);assert.equal(result.productionEligible,false);
 }
});
test('postponements, duplicates and reversed fixtures cannot confirm an NHL conflict',()=>{
 for(const events of [[],[official,official],[{...official,gameState:'LIVE'}],[{...official,gameScheduleState:'PPD'}],
  [{...official,homeTeam:official.awayTeam,awayTeam:official.homeTeam}]]){
  assert.equal(reconcileStart(row,scores(confirm([target],events)),now).scheduleConflict,true);
 }
});
test('every supported scoreboard uses unique pregame evidence and preserves the original quote timestamp',()=>{
 for(const sport of ['NBA','NFL','MLB','NCAAB','NCAAF','WNBA','MLS','EPL']){
  const data=scores([target],sport);
  for(const kind of ['games','props']){
   const quote={...row,sport,kind};
   const resolved=reconcileStart(quote,data,now);
   assert.equal(resolved.startsAt,date);assert.equal(resolved.quotedStartsAt,quote.startsAt);
   assert.equal(researchQuoteKey(resolved),researchQuoteKey(quote));
   assert.equal(resolved.market,quote.market);assert.equal(resolved.productionEligible,false);
  }
 }
});
test('no automatic shift for stale, incomplete, ambiguous, unverified or excessive differences',()=>{
 const q={...row,sport:'MLB'},data=scores([target],'MLB');
 for(const change of [{games:[target,{...target,id:'2',time:time+5400000}]},{missingUpcomingDates:1},
  {games:[{...target,scheduleVerified:false}]},{games:[{...target,time:time+10800000}]},
  {generatedAt:iso(now-700000)},{league:'NBA'},{productionEligible:true},{games:[{...target,homeName:'Other'}]}]){
  assert.equal(reconcileStart(q,{...data,...change},now).startsAt,q.startsAt);
 }
 assert.equal(reconcileStart({...q,startsAt:iso(time+7200000)},{...data,generatedAt:iso(time+3600001)},time+3600001).scheduleConflict,true);
});
test('upcoming games automatically reload without losing the active scope',async()=>{
 let clock=now;const urls=[];
 const loader=createResearchLoader({now:()=>clock,fetchImpl:async url=>{urls.push(url);return {ok:true,json:async()=>({events:[],fetchedAt:iso(clock)})};}});
 await loader.load('NHL','games',{markets:['spread']});
 clock+=209999;await loader.refreshDue();assert.equal(urls.length,1);
 clock++;await loader.refreshDue();assert.equal(urls.length,2);
 assert.ok(urls.every(url=>url.includes('markets=spread')));
});
test('schedule-only checks work when the provider rejects date ranges',async t=>{
 const days=[];
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.hostname==='api-web.nhle.com')return {ok:false};
  const date=url.searchParams.get('dates');
  days.push(date);
  return {ok:/^\d{8}$/.test(date),json:async()=>({events:[]})};
 });
 for(const league of ['NFL','NBA','NHL','MLB','WNBA','NCAAF','NCAAB','EPL','MLS']){
  const result=await recentScores({method:'GET',query:{recentScores:league,scheduleOnly:'1'}},
   {setHeader(){},status(code){return {json:data=>({code,data})}}});
  assert.equal(result.code,200);
  assert.equal(result.data.missingUpcomingDates,0);
  assert.equal(new Set(days.splice(0)).size,4);
 }
});
