import assert from 'node:assert/strict';
import test from 'node:test';
import {extractGame,recentScores} from '../../sharp-service/lib/recent-scores.js';
import {supplementalEstimate} from '../../sharp-service/research-estimates.js';
import {rawNflEstimate} from '../../sharp-service/nfl-research-probability.js';
import {propSamples} from '../../sharp-service/lib/nba-prop-samples.js';
import {RESEARCH_PROP_MARKETS} from '../../sharp-service/research-scope.js';
const now=Date.parse('2026-12-25T14:00:00Z'),iso=n=>new Date(now+n).toISOString();
const base={sport:'NHL',kind:'games',marketType:'total',line:5.5,side:'OVER',period:'game',
 home:'Home',away:'Away',startsAt:iso(60000),available:true,freshness:'CURRENT',market:.51,priceCheck:{status:'COMPARABLE'},model:null};
function scores(league='NHL'){
 const target={time:now+60000,id:'next',homeName:'Home',awayName:'Away',home:'H',away:'A'};
 return {league,generatedAt:iso(-1),productionEligible:false,games:[target,...Array.from({length:10},(_,i)=>({
  time:now-86400000*(i+1),id:String(i),home:i%2?'H':'B',away:i%2?'C':'A',game:[4,2],reg:[2,2],'1h':[1,0]
 }))]};
}
test('supplemental estimates price the exact period and side without enabling production',()=>{
 for(const sport of ['MLB','NHL','NBA','NCAAF','NCAAB','WNBA']){
  const predict=change=>supplementalEstimate({...base,sport,...change},scores(sport),now);
  assert.equal(predict({}).model,11/12);
  assert.equal(predict({side:'UNDER'}).model,1/12);
  assert.equal(predict({lineType:'ALTERNATE',line:6.5}).model,1/12);
  assert.equal(predict({marketType:'moneyline',line:null,side:'AWAY'}).model,1/12);
  assert.equal(predict({marketType:'spread',line:-1.5,side:'HOME'}).model,11/12);
  assert.equal(predict({marketType:'spread',line:1.5,side:'AWAY'}).model,1/12);
  assert.equal(predict({}).productionEligible,false);
  assert.equal(predict({model:.67}).model,.67);
 }
 for(const sport of ['NHL','MLS','EPL']){
  const estimate=side=>supplementalEstimate({...base,sport,marketType:'threeWay',period:'reg',line:null,side},scores(sport),now).model;
  assert.equal(estimate('DRAW'),11/13);
  assert.equal(estimate('HOME')+estimate('AWAY')+estimate('DRAW'),1);
 }
 for(const sport of ['NBA','NFL','WNBA','NCAAF','NCAAB'])
  assert.equal(supplementalEstimate({...base,sport,period:'1h'},scores(sport),now).model,1/12);
});
test('missing, stale, mixed or ambiguous history and invalid prices are withheld',()=>{
 for(const change of [{home:'Other'},{startsAt:iso(50000)},{available:false},{quoteConflict:true},{period:'unverified'},
  {freshness:'STALE'},{priceCheck:{status:'NOT_COMPARABLE'}},{market:null},{line:6},{sport:'NFL'}])
  assert.equal(supplementalEstimate({...base,...change},scores(),now).model,null);
 const data=scores();
 for(const patch of [{generatedAt:iso(-600001)},{generatedAt:iso(10)},{games:[...data.games,data.games[0]]},
  {games:data.games.slice(0,-1)},{productionEligible:true},{league:'MLB'}])
  assert.equal(supplementalEstimate(base,{...data,...patch},now).model,null);
});
test('exact scoreboard periods use completed segments only and discard live events',()=>{
 const competitor=(homeAway,id)=>({team:{id,displayName:id},homeAway,score:'6',linescores:[{value:1},{value:2},{value:3}]});
 const e={id:1,date:iso(-200),status:{type:{state:'post',completed:true}},competitions:[{competitors:[competitor('home','H'),competitor('away','A')]}]};
 assert.deepEqual(extractGame(e,'NHL',now).reg,[6,6]);
 assert.deepEqual(extractGame(e,'NCAAB',now)['1h'],[1,1]);
 assert.deepEqual(extractGame(e,'NBA',now)['1h'],[3,3]);
 assert.equal(extractGame(e,'MLB',now)['1h'],undefined);
 e.status.type.state='in';assert.equal(extractGame(e,'NFL',now),null);
});
test('recent score endpoint shares simultaneous reads and rejects custom sources',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async url=>{
  calls++;assert.equal(url.hostname,'site.api.espn.com');
  return {ok:true,json:async()=>({events:[]})};
 });
 const run=query=>recentScores({method:'GET',query},{setHeader(){},status(code){return {json:data=>({code,data})}}});
 assert.equal((await run({recentScores:'arbitrary'})).code,400);
 assert.equal((await run({recentScores:'MLB',url:'other'})).code,400);
 assert.equal(calls,0);
 const [a,b]=await Promise.all([run({recentScores:'MLB'}),run({recentScores:'MLB'})]);
 assert.equal(a.code,200);assert.deepEqual(a,b);assert.equal(calls,3);
});
test('NBA prop sample verifies stat totals, same-team appearances and injury conflicts',()=>{
 const history=Array.from({length:6},(_,id)=>({summary:{id:String(id),startsAt:iso(-(id+1)*86400000),observedAt:iso(-2),
  players:[{id:'p',teamId:'T',minutes:30,points:19,rebounds:5,assists:2,threePointersMade:2}],
  backupEvidence:{retrievedAt:iso(-2),bdlGameID:id,sourceSha256:'h',playerCrosswalk:[{teamId:'T',sgoPlayerID:'p',bdlPlayerID:1}]}},
  archiveSha256:'h',raw:{id,status:'Final',home_team:{players:[{player:{id:1},min:'30:00',pts:19,ast:2,reb:5,fg3m:2}]}}}));
 const event={eventID:'next',startsAt:base.startsAt},binding={...event,contract:'sgo-event-roster-v1',teamId:'T',playerID:'p'};
 const sample=propSamples({history,generatedAt:iso(-1)},now);
 for(const statID of RESEARCH_PROP_MARKETS.NBA){
  const playerSample=sample(event,{explanationBinding:binding,prop:{statID,playerID:'p'}});
  assert.equal(playerSample.length,6);
  if(statID==='points+rebounds+assists')assert.equal(playerSample[0],26);
  const prop={...base,kind:'props',sport:'NBA',marketType:statID,line:1.5,playerSample,matchupIdentityStatus:'VERIFIED'};
  assert.equal(supplementalEstimate(prop,null,now).model,7/8);
  for(const patch of [{matchupIdentityStatus:'CONFLICT'},{period:'1h'},{propReadiness:{availability:{status:'OUT'}}},{playerSample:playerSample.slice(1)}])
   assert.equal(supplementalEstimate({...prop,...patch},null,now).model,null);
 }
 history[0].archiveSha256='wrong';
 assert.equal(propSamples({history,generatedAt:iso(-1)},now)(event,{explanationBinding:binding,prop:{statID:'points',playerID:'p'}}),null);
});
test('NFL conditional moneyline, alternate spreads and totals never substitute the book price',()=>{
 const m={version:'NFL Team Markets v3-shadow',independentHomeMargin:3,independentTotal:43};
 const ml={marketType:'moneyline',side:'HOME',line:null,priceCheck:{conditionalMarketProbability:.8}};
 assert.ok(rawNflEstimate(ml,m).conditional<.65);
 assert.equal(rawNflEstimate(ml,m).probability,undefined);
 assert.equal(rawNflEstimate({...ml,priceCheck:{}},m),null);
 assert.ok(rawNflEstimate({...base,marketType:'spread',side:'HOME',line:-2.5},m).probability>.5);
 assert.ok(rawNflEstimate({...base,line:43.5},m).probability<.5);
 assert.equal(rawNflEstimate({...base,line:43},m),null);
});

import {normalizeSharpApiBoardRows} from '../../sharp-service/lib/sharpapi-provider.js';
import {normalizeGameResearch} from '../../sharp-service/research-comparison.js';
test('sport-specific main lines verify only for their own league and period',()=>{
 for(const [league,sport,spread,total] of [['NHL','hockey','puck_line','total_goals'],['MLB','baseball','run_line','total_runs']]){
  const rows=['home','away','over','under'].map((selection_type,i)=>({event_id:'a',sport,league,is_main_line:true,
   home_team:'Home',away_team:'Away',event_start_time:base.startsAt,sportsbook:'draftkings',
   market_type:i<2?spread:total,selection_type,line:[-1.5,1.5,5.5,5.5][i],odds_american:-110,timestamp:iso(-1)}));
  const read=()=>normalizeGameResearch({events:normalizeSharpApiBoardRows(rows,{league,now,mainRequest:true}),
   providerObservations:[{league,provider:'SharpAPI',fetchedAt:iso(-1)}]},league,now);
  assert.equal(read().length,4);
  assert.ok(read().every(r=>r.period==='game'&&r.market===.5));
  for(const r of rows)r.market_ref={label:league==='MLB'?'First 5':'First period'};
  assert.ok(read().every(r=>r.market===null));
 }
});
test('NFL whole-number totals and spreads exclude pushes on both sides',()=>{
 const m={version:'NFL Team Markets v3-shadow',independentHomeMargin:4,independentTotal:43};
 const p=(marketType,side,line)=>rawNflEstimate({marketType,side,line,priceCheck:{conditionalMarketProbability:.5}},m).conditional;
 assert.ok(p('total','OVER',42)>.5);
 assert.ok(Math.abs(p('total','OVER',42)+p('total','UNDER',42)-1)<1e-10);
 assert.ok(Math.abs(p('spread','HOME',-3)+p('spread','AWAY',3)-1)<1e-10);
});
test('daily scoreboards accept missing future dates but reject historical gaps',async t=>{
 let fail=false;
 t.mock.method(globalThis,'fetch',async url=>{
  assert.match(url.searchParams.get('dates'),/^\d{8}$/);
  return {ok:!fail&&url.searchParams.get('dates')!==new Date(Date.now()+86400000).toISOString().slice(0,10).replaceAll('-',''),json:async()=>({events:[]})};
 });
 const run=recentScores=>({method:'GET',query:{recentScores}});
 const res={setHeader(){},status(code){return {json:()=>code}}};
 assert.equal(await recentScores(run('NHL'),res),200);
 fail=true;
 assert.equal(await recentScores(run('NBA'),res),503);
});
test('NHL abbreviated names require the exact scheduled ESPN team, opponent and time',()=>{
 const data=scores();
 Object.assign(data.games[0],{homeName:'Washington Capitals',awayName:'Columbus Blue Jackets'});
 for(const g of data.games){
  if(g.home==='H')g.home='23';
  if(g.away==='A')g.away='29';
 }
 const row={...base,home:'WAS Capitals',away:'CBJ Blue Jackets'};
 assert.equal(supplementalEstimate(row,data,now).model,11/12);
 assert.equal(supplementalEstimate({...row,home:'LA Kings'},data,now).model,null);
 assert.equal(supplementalEstimate(row,{...data,games:data.games.map(g=>({...g,home:'8'}))},now).model,null);
});
test('college football limits the scoreboard to one week and verifies the school ID',async t=>{
 t.mock.method(Date,'now',()=>Date.parse('2026-10-10T12:00Z'));
 const queries=[];
 t.mock.method(globalThis,'fetch',async url=>{
  queries.push(url.searchParams);
  return {ok:true,json:async()=>({events:[]})};
 });
 const response=await recentScores({method:'GET',query:{recentScores:'NCAAF'}},{setHeader(){},status(code){return {json:()=>code}}});
 assert.equal(response,200);
 assert.equal(queries.filter(q=>q.get('dates').includes('-')).length,12);
 assert.ok(queries.every(q=>q.get('groups')==='80'&&q.get('limit')==='200'));
 const data=scores('NCAAF');
 data.games[0].homeName='North Carolina Tar Heels';
 for(const g of data.games)if(g.home==='H')g.home='153';
 const row={...base,sport:'NCAAF',home:'North Carolina'};
 assert.equal(supplementalEstimate(row,data,now).model,11/12);
 assert.equal(supplementalEstimate({...row,home:'North Carolina State'},data,now).model,null);
});
test('bowl history requires matching regular season schedules for both participants',async t=>{
 t.mock.method(Date,'now',()=>now);
 const team=(homeAway,id)=>({homeAway,team:{id,displayName:id},score:{value:14}});
 const event=(id,date,h,a,state)=>({id,date,season:{year:2026},status:{type:{state,completed:state==='post'}},
  competitions:[{competitors:[team('home',h),team('away',a)]}]});
 t.mock.method(globalThis,'fetch',async url=>{
  const id=url.pathname.split('/').at(-2);
  if(url.pathname.endsWith('/scoreboard'))return {ok:true,json:async()=>({events:[event('s',iso(60000),'1','2','pre')]})};
  return {ok:true,json:async()=>({team:{id},events:[event(id,iso(-600000),id,'3','post')]})};
 });
 const data=await recentScores({method:'GET',query:{recentScores:'NCAAF'}},{setHeader(){},status(code){return {json:x=>x}}});
 assert.equal(data.games.length,3);
 assert.deepEqual(data.games.find(g=>g.id==='1').game,[14,14]);
});
