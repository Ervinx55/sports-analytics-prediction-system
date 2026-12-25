import test from 'node:test';
import assert from 'node:assert/strict';
import {nflGameResearch} from '../../sharp-service/nfl-game-research.js';
import {manualStudy,houPhi} from '../../sharp-service/nfl-scenarios.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';

const now=Date.parse('2026-12-25T01:08:00Z'), generatedAt=new Date(now).toISOString();
const row={away:houPhi.away,home:houPhi.home,eventID:'match',startsAt:houPhi.kickoff,period:'game',
 marketType:'total',side:'OVER',line:35.5,lineType:'MAIN',available:true,freshness:'CURRENT'};
const market={marketType:'total',side:'over',line:35.5,probabilitySource:'market_blend',
 independentContributionWeight:.125,modelProbability:.53};
const event={eventID:row.eventID,startsAt:row.startsAt,available:true,
 matchup:{away:{name:row.away,id:'HOU'},home:{name:row.home,id:'PHI'}},
 forecastReadiness:{available:true,historicalReplay:false},
 model:{productionEligible:false,projectedTotal:38,projectedHomeMargin:-6},markets:[market]};
const snapshot={league:'NFL',productionEligible:false,generatedAt,events:[event]};
test('NFL game scores preserve away/home margin and use only a matching market blend',()=>{
 const read=nflGameResearch(row,snapshot,now);
 assert.equal(read.game.away,22);assert.equal(read.game.home,16);assert.equal(read.probability,.53);
 for(const patch of [{period:'unverified'},{period:'reg'},{lineType:'ALTERNATE'},{side:'UNDER'},
  {line:36.5},{line:35},{quoteConflict:true},{freshness:'STALE'},{available:false},{marketType:'spread'}]){
  const info=nflGameResearch({...row,...patch},snapshot,now);
  assert.equal(info.probability,undefined);assert.equal(info.game.total,38);
 }
 for(const markets of [[market,market],[{...market,probabilitySource:'market_only'}],[]]){
  assert.equal(nflGameResearch(row,{...snapshot,events:[{...event,markets}]},now).probability,undefined);
 }
});
test('NFL expired, duplicate, mismatched or blocked forecasts never provide a score',()=>{
 for(const patch of [{generatedAt:new Date(now+1).toISOString()},{generatedAt:new Date(now-301000).toISOString()},
  {events:[event,event]},{events:[{...event,eventID:'other'}]},{events:[{...event,startsAt:generatedAt}]},
  {events:[{...event,forecastReadiness:{available:false}}]},{events:[{...event,matchup:{}}]}]){
  assert.equal(nflGameResearch(row,{...snapshot,...patch},now).game,undefined);
 }
 assert.equal(nflGameResearch(row,{...snapshot,generatedAt:row.startsAt},Date.parse(row.startsAt)).game,undefined);
});
test('manual pregame calculation prices joint outcomes, preserving overlapping totals',()=>{
 const s=manualStudy(houPhi);
 assert.equal(s.total.toFixed(1),'36.4');assert.equal(s.over.toFixed(3),'0.497');
 assert.deepEqual(s.combos.map(x=>[x.probability.toFixed(3),x.ev.toFixed(2)]),[['0.415','-8.16'],['0.429','-11.63']]);
});
test('NFL games display quotes first, survive outages and skip the model for first halves',async()=>{
 const calls=[],states=[];
 const board={source:'SportsGameOdds',providerObservations:[{league:'NFL',provider:'SportsGameOdds',fetchedAt:generatedAt}],
  events:[{...event,league:'NFL',markets:{total:{over:{oddID:'points-all-game-ou-over',
   books:{draftkings:{line:35.5,odds:-106,updatedAt:generatedAt,available:true}}}}}}]};
 let offline=false;
 const loader=createResearchLoader({now:()=>now,onChange:s=>states.push(s),fetchImpl:async url=>{
  calls.push(url);
  if(offline&&url==='/api/nflmodel')throw Error('offline');
  return {ok:true,json:async()=>url==='/api/nflmodel'?snapshot:board};
 }});
 await loader.load('NFL','games');
 assert.equal(states.at(-2).nflSnapshot.loading,true);
 assert.equal(nflGameResearch(loader.state.rows[0],loader.state.nflSnapshot,now).probability,.53);
 offline=true;await loader.load('NFL','games');
 assert.equal(loader.state.rows.length,1);assert.equal(loader.state.nflSnapshot,null);
 await loader.load('NFL','games',{period:'1h'});
 assert.equal(calls.filter(s=>s==='/api/nflmodel').length,2);
});

import {normalizeSharpApiBoardRows} from '../../sharp-service/lib/sharpapi-provider.js';
import {normalizeTheOddsApiBoard} from '../../sharp-service/lib/the-odds-api-provider.js';
import {normalizeGameResearch} from '../../sharp-service/research-comparison.js';
const readBoard=(events,provider='SharpAPI')=>normalizeGameResearch({
 events,providerObservations:[{league:'NFL',provider,fetchedAt:generatedAt}]},'NFL',now);
test('NFL main feed verifies scoped two-sided prices and preserves conflicting periods',()=>{
 const prices=['over','under'].map(selection_type=>({event_id:'test',sport:'football',league:'NFL',
  home_team:row.home,away_team:row.away,event_start_time:row.startsAt,sportsbook:'draftkings',
  market_type:'total_points',selection_type,line:47.5,odds_american:-110,timestamp:generatedAt}));
 const read=(mainRequest=true)=>readBoard(normalizeSharpApiBoardRows(prices,{league:'NFL',now,mainRequest}));
 assert.equal(read().length,2);
 assert.ok(read().every(r=>r.period==='game'&&r.market===.5));
 assert.ok(read(false).every(r=>r.period==='unverified'&&r.market===null));
 prices[1].market_ref={period_id:'1h'};
 assert.ok(read().every(r=>r.market===null));
 delete prices[1].market_ref;
 prices[1].line=48.5;
 assert.ok(read().every(r=>r.market===null));
 prices.forEach((q,i)=>Object.assign(q,{line:i?-3:3,market_type:'point_spread',selection_type:i?'home':'away'}));
 assert.equal(read()[0].priceCheck.conditionalMarketProbability,.5);
 assert.equal(read()[0].market,null);
});
test('NFL h2h excludes ties, stale and missing opposite prices',()=>{
 const outcomes=[row.home,row.away].map(name=>({name,price:-110}));
 const market={key:'h2h',outcomes,last_update:generatedAt};
 const read=()=>readBoard(normalizeTheOddsApiBoard([{id:'h',sport_key:'americanfootball_nfl',commence_time:row.startsAt,
  home_team:row.home,away_team:row.away,bookmakers:[{key:'fanduel',markets:[market]}]}],{league:'NFL',now}),'The Odds API');
 assert.equal(read()[0].priceCheck.conditionalMarketProbability,.5);
 assert.equal(read()[0].market,null);
 market.last_update=new Date(now-3600000).toISOString();
 assert.equal(read()[0].priceCheck.conditionalMarketProbability,undefined);
 market.last_update=generatedAt;
 outcomes.pop();
 assert.equal(read()[0].priceCheck.conditionalMarketProbability,undefined);
});
