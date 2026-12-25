import test from 'node:test';
import assert from 'node:assert/strict';
import {projectGameLines} from '../../sharp-service/lib/nba-game-totals.js';
import {lineEstimate,withGameEstimate} from '../../sharp-service/nba-game-lines.js';
import {mountNbaForecast} from '../../sharp-service/nba-forecast-view.js';
import {normalizeGameResearch} from '../../sharp-service/research-comparison.js';

const asOf='2026-12-19T17:00:00Z',startsAt='2026-12-20T02:00:00Z';
const game={eventId:'123',home:'DEN',away:'LAL',startsAt};
const history=Array.from({length:6},(_,i)=>({...game,eventId:String(i),completed:true,
 startsAt:new Date(Date.parse(asOf)-(i+1)*86400000).toISOString(),homeScore:120,awayScore:104}));
const project=(historicalGames=history,historyComplete=true)=>projectGameLines({asOf,historicalGames,historyComplete,upcomingGames:[game]});
const row=project().rows[0];

test('full-game total and spread reconcile to scores without future games, repeats or invalid finals',()=>{
 const ignored=[history[0],{...history[0],eventId:'late',startsAt},{...history[0],eventId:'bad',homeScore:0},{...history[0],eventId:'live',completed:false}];
 assert.deepEqual(project(history.concat(ignored)),project());
 assert.equal(row.projectedTotal,224);
 assert.ok(row.projectedHomeSpread<0);
 assert.equal(row.projectedAwayPoints+row.projectedHomePoints,224);
 assert.ok(Math.abs(row.projectedAwayPoints-row.projectedHomePoints-row.projectedHomeSpread)<1e-8);
 assert.equal(project().automaticBuyEnabled,false);
 for(const result of [project(history,false),project(history.slice(0,3))]){
  assert.equal(result.rows[0].projectedTotal,null);
  assert.equal(result.rows[0].projectedHomeSpread,null);
 }
});

test('high-scoring teams increase the projection with shrinkage toward league scoring',()=>{
 const other=history.map(g=>({...g,home:'BOS',away:'NYK',eventId:'other'+g.eventId,homeScore:100,awayScore:90}));
 const total=project(history.concat(other)).rows[0].projectedTotal;
 assert.ok(total>207&&total<224);
});

test('handicap signs, complementary sides and pushes',()=>{
 for(const [market,a,b,line,opp] of [['spread','HOME','AWAY',-1.5,1.5],['total','OVER','UNDER',218.5,218.5]]){
  const x=lineEstimate(row,market,a,line),y=lineEstimate(row,market,b,opp);
  assert.ok(x.points>0&&x.probability>.5);
  assert.ok(Math.abs(x.probability+y.probability-1)<1e-10);
  assert.equal(lineEstimate(row,market,a,Math.floor(line)),null);
 }
 assert.ok(lineEstimate(row,'spread','HOME',-20.5).probability<.5);
});

test('provider markets require matching teams, tipoff, full game and a fresh paired price',()=>{
 const leg=(oddID,line)=>({oddID,books:{draftkings:{line,available:true,updatedAt:asOf,odds:-110}}});
 const data={providerObservations:[{league:'NBA',fetchedAt:asOf}],events:[{eventID:'provider',league:'NBA',startsAt,
  matchup:{home:{name:'Denver Nuggets',id:'DEN_NBA'},away:{name:'Los Angeles Lakers',id:'LAL_NBA'}},
  markets:{spread:{home:leg('points-home-game-sp-home',-1.5),away:leg('points-away-game-sp-away',1.5)},
   total:{over:leg('points-all-game-ou-over',222.5),under:leg('points-all-game-ou-under',222.5)}}}]};
 const quotes=normalizeGameResearch(data,'NBA',Date.parse(asOf));
 assert.equal(quotes.length,4);
 for(const q of quotes){
  const result=withGameEstimate(q,[row]);
  assert.ok(Number.isFinite(result.model));
  assert.equal(result.market,.5);
  assert.equal(result.productionEligible,false);
  for(const change of [{period:'1h'},{home:'Boston Celtics'},{homeID:'BOS_NBA'},{startsAt:asOf},{available:false},{quoteConflict:true}]){
   assert.equal(withGameEstimate({...q,...change},[row]).model,null);
  }
  assert.equal(withGameEstimate(q,[row,row]).model,null);
 }
 for(const q of normalizeGameResearch(data,'NBA',Date.parse(asOf)+3600000))assert.equal(withGameEstimate(q,[row]).model,null);
});

test('manual line calculator works without an odds feed and survives a timer tick until expiry',async()=>{
 let now=Date.parse(asOf),tick;
 const node=tag=>({tag,style:{},children:[],append(x){this.children.push(x);},replaceChildren(){this.children=[];},addEventListener(k,f){this[k]=f;}});
 const button=node('button'),list=node('div'),status=node('p');
 mountNbaForecast({list,button,status,clock:()=>now,interval:f=>{tick=f;},document:{createElement:node},
  request:async()=>({ok:true,json:async()=>({...project(),scoreboardCoverage:{daysRequested:21,daysAvailable:21,upcomingAvailable:true}})})});
 await button.click();
 assert.match(JSON.stringify(list),/Model total · 224.0/);
 const panel=list.children[0].children.find(n=>n.tag==='details');
 const input=panel.children[3].children[0];
 input.value='218.5';input.input();
 assert.match(panel.children[4].textContent,/5.5 pts toward Over/);
 now+=30000;tick();assert.ok(list.children[0].children.includes(panel));
 now+=600000;tick();assert.equal(list.children.length,0);
});

test('unverified periods can show an independent reference only, never a price comparison',()=>{
 const q={sport:'NBA',kind:'games',home:'Denver Nuggets',away:'Los Angeles Lakers',available:true,
  startsAt,marketType:'total',period:'unverified',model:null,side:'OVER',line:223.5};
 const ref=withGameEstimate(q,[row]);
 assert.equal(ref.fullGameLine,'224.0');
 assert.equal(ref.model,null);
 assert.equal(ref.productionEligible,false);
 assert.equal(withGameEstimate({...q,marketType:'spread'},[row]).fullGameLine,'DEN '+row.projectedHomeSpread.toFixed(1));
 assert.equal(withGameEstimate({...q,period:'1h'},[row]).fullGameLine,undefined);
});

test('Boston vs Miami winner uses the matched side and withholds unverified comparisons',()=>{
 const forecast={home:'BOS',away:'MIA',startsAt,homeWinProbability:.63,awayWinProbability:.37};
 const quote={kind:'games',sport:'NBA',marketType:'moneyline',period:'game',startsAt,
  home:'Boston Celtics',away:'Miami Heat',homeID:'BOSTON_CELTICS_NBA',awayID:'MIAMI_HEAT_NBA',
  player:'Boston Celtics',side:'HOME',available:true,model:null,market:.65,priceCheck:{status:'COMPARABLE'}};
 const attach=(change={},games=[forecast])=>withGameEstimate({...quote,...change},games);
 assert.equal(attach().model,.63);
 assert.equal(attach().productionEligible,false);
 assert.equal(attach({side:'AWAY',player:'Miami Heat'}).model,.37);
 assert.match(attach({period:'unverified',market:null}).fullGameLine,/Boston Celtics win 63.0%/);
 for(const change of [{period:'unverified'},{period:'reg'},{period:'1h'},{priceCheck:{status:'NOT_COMPARABLE'}},
  {market:null},{available:false},{homeID:'MIAMI_HEAT_NBA'},{startsAt:asOf},{quoteConflict:true}]){
  assert.equal(attach(change).model,null);
 }
 assert.equal(attach({},[forecast,forecast]).model,null);
 assert.equal(attach({},[{...forecast,awayWinProbability:null}]).model,null);
});
