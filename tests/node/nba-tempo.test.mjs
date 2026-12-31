import test from 'node:test';
import assert from 'node:assert/strict';
import {candidate,statusFor,makeTeamSample} from '../../sharp-service/nba-tempo.js';
import {parseBox} from '../../sharp-service/lib/nba-tempo-boxes.js';
const now=Date.parse('2026-12-19T23:00:00Z');
const row={eventId:'200',startsAt:'2026-12-20T02:00:00Z',home:'DEN',away:'LAL',
 projectedHomePoints:115,projectedAwayPoints:110,projectedHomeMargin:5,projectedTotal:225};
const players=Array.from({length:10},(_,i)=>({portraitId:String(i+123),name:i?'Reserve '+i:'Test Player',minutes:24,points:i?10:30}));
const team={players,points:120,poss:100},opp={poss:100,points:100};
const sample=makeTeamSample(team,opp);
const boxes=Array.from({length:5},(_,i)=>({id:String(i),start:now-(i+1)*86400000,received:now-(i+.5)*86400000,teams:{DEN:sample,LAL:sample}}));
test('pace normalizes overtime and checks reconciled minutes and scoring',()=>{
 assert.equal(sample.pace,100);assert.equal(sample.off,120);assert.equal(sample.def,100);
 assert.equal(makeTeamSample({...team,points:121},opp),null);
 const ot=makeTeamSample({...team,players:players.map(p=>({...p,minutes:26.5}))},opp);
 assert.ok(Math.abs(ot.pace-100*48/53)<.001);
});
test('rotation conserves 240 minutes, excludes outs and preserves conditional roles',()=>{
 const base=candidate(row,boxes,now);
 const adjusted=candidate(row,boxes,now,(t,p)=>p==='Test Player'?(t==='DEN'?'Out':'Questionable'):'Not listed');
 assert.equal(adjusted.home.rotation.find(p=>p.name==='Test Player').minutes,0);
 assert.equal(adjusted.away.rotation.find(p=>p.name==='Test Player').minutes,24);
 assert.ok(Math.abs(adjusted.home.rotation.reduce((s,p)=>s+p.minutes,0)-240)<.001);
 assert.ok(adjusted.projectedTotal<base.projectedTotal);
 assert.ok(adjusted.projectedHomeMargin<base.projectedHomeMargin);
 assert.equal(adjusted.productionEligible,false);
});
test('incomplete, duplicate, late, future and tipoff data cannot create forecasts',()=>{
 assert.equal(candidate(row,boxes.slice(2),now),null);
 assert.equal(candidate(row,[...boxes,boxes[0]],now),null);
 assert.equal(candidate(row,boxes,Date.parse(row.startsAt)),null);
 assert.equal(candidate(row,boxes.map(b=>({...b,received:now+1})),now),null);
 assert.equal(candidate(row,boxes.map(b=>({...b,start:now+1})),now),null);
});
test('official report must match team, game and time and be fresh',()=>{
 const report={sha256:'a'.repeat(64),url:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-19_05_45PM.pdf',
  publishedAt:new Date(now-900000).toISOString(),retrievedAt:new Date(now).toISOString(),
  rows:[{team:'Denver Nuggets',player:'Player, Test',submission:'SUBMITTED',gameDate:'12/19/2026',gameTime:'09:00 (ET)',matchup:'LAL@DEN',status:'Out'}]};
 assert.equal(statusFor(row,'DEN','Test Player',report,now),'Out');
 assert.equal(statusFor(row,'LAL','Test Player',report,now),'Unknown');
 assert.equal(statusFor(row,'DEN','Test Player',report,now+6000000),'Unknown');
});
test('parse only reconciled ESPN final box scores with both teams',()=>{
 const groups=['LAL','DEN'].map(abbreviation=>({team:{abbreviation},statistics:[{labels:['MIN','FG','FT','OREB','TO','PTS'],
 athletes:players.map(p=>({athlete:{displayName:p.name},stats:['24','4-9','0-0','1','2',String(p.points)]}))}]}));
 const raw={header:{id:'123',competitions:[{status:{type:{completed:true}}}]},boxscore:{players:groups}};
 const game={...row,eventId:'123',startsAt:new Date(now-86400000).toISOString(),homeScore:120,awayScore:120};
 assert.equal(parseBox(raw,game,now).teams.DEN.pace,100);
 assert.equal(parseBox(raw,{...game,homeScore:130},now),null);
 assert.equal(parseBox(raw,{...game,eventId:'124'},now),null);
});

import {mountNbaForecast} from '../../sharp-service/nba-forecast-view.js';
import {withGameEstimate} from '../../sharp-service/nba-game-lines.js';

test('automatic report changes reprice all markets from the original score snapshot',async()=>{
 let clock=now,tick,game,state='Questionable';
 const original={...row,homeWinProbability:.66,awayWinProbability:.34,
  modelOrigin:'INDEPENDENT_UNCALIBRATED_NBA_MARGIN_BASELINE',calibrationState:'NOT_VALIDATED'};
 const snapshot={status:'RESEARCH_SHADOW',historyComplete:true,productionEligible:false,automaticBuyEnabled:false,
  scoreboardCoverage:{daysRequested:21,daysAvailable:21,upcomingAvailable:true},
  generatedAt:new Date(now).toISOString(),rows:[original],boxes};
 const report=()=>({sha256:'a'.repeat(64),url:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-19_05_45PM.pdf',
  publishedAt:new Date(now-900000).toISOString(),retrievedAt:new Date(clock).toISOString(),
  rows:[{team:'Denver Nuggets',player:'Player, Test',submission:'SUBMITTED',gameDate:'12/19/2026',gameTime:'09:00 (ET)',matchup:'LAL@DEN',status:state,reason:'Ankle'}]});
 const node=()=>({append(){},replaceChildren(){},addEventListener(){}});
 const refresh=mountNbaForecast({tempo:true,list:node(),status:node(),button:node(),document:{createElement:node},
  clock:()=>clock,interval:f=>{tick=f;},onChange:s=>{game=s?.rows[0];},
  request:async url=>({ok:true,json:async()=>url==='/api/nbaavailability'?report():url.endsWith('&tempo=1')?snapshot:null})});
 const markets=()=>['moneyline','spread','total'].map(marketType=>withGameEstimate({
  kind:'games',sport:'NBA',period:'game',home:'DEN',away:'LAL',startsAt:row.startsAt,marketType,
  side:marketType==='total'?'OVER':'HOME',line:marketType==='total'?225.5:-3.5,
  available:true,market:.5,priceCheck:{status:'COMPARABLE'}},[game]).model);
 await refresh();
 assert.match(game.rotationNote,/Assumes playing/);
 assert.deepEqual(game.availability.players,[{team:'DEN',name:'Test Player',status:'Questionable',reason:'Ankle',portraitId:'123'}]);
 const before=markets();
 assert.ok(before.every(Number.isFinite));
 state='Out';clock+=60000;await tick();
 assert.match(game.rotationNote,/Out · Test Player/);
 assert.equal(game.availability.players[0].status,'Out');
 assert.ok(markets().every((x,i)=>Number.isFinite(x)&&x<before[i]));
 assert.equal(game.projectedHomeSpread,-game.projectedHomeMargin);
 assert.equal(game.homeWinProbability+game.awayWinProbability,1);
 assert.equal(game.productionEligible,false);
 state='Available';clock+=60000;await tick();
 assert.deepEqual(game.availability.players,[]);
 assert.deepEqual(markets(),before);
 assert.equal(original.projectedHomePoints,115);
});
