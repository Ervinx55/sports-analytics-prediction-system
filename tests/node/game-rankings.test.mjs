import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankGamePicks} from '../../sharp-service/board-edges.js';

test('game rankings retain one best current edge per event and respect reviews',()=>{
 const row={kind:'games',eventID:'a',period:'game',lineType:'MAIN',freshness:'CURRENT',available:true,
  startsAt:'2026-12-30T22:00:00Z',priceCheck:{status:'COMPARABLE'},marketType:'spread',market:.5,model:.54,odds:-110};
 const rows=[row,{...row,model:.58},{...row,eventID:'b',model:.56},{...row,eventID:'c',model:.7}];
 for(const patch of [{model:.49},{freshness:'STALE'},{available:false},{lineType:'ALT'},{quoteConflict:true},
  {scheduleConflict:true},{priceCheck:null},{nflForecast:{historyOnly:true}},{kind:'props'},{startsAt:'2026-12-30T19:00:00Z'}]){
  rows.push({...row,eventID:'excluded',model:.9,...patch});
 }
 const result=rankGamePicks(rows,[{eventId:'c',marketType:'spread',decision:'AVOID'}],Date.parse('2026-12-30T20:00:00Z'));
 assert.deepEqual(result.map(({r})=>[r.eventID,r.model]),[['a',.58],['b',.56]]);
});

import {nbaGameHold,withGameEstimate} from '../../sharp-service/nba-game-lines.js';
import {teamAbsences} from '../../sharp-service/nba-manual.js';

test('Dallas replay: both teams, all markets and rotation omissions respect the same hold',()=>{
 const now=Date.parse('2027-01-02T00:24:00Z'),startsAt='2027-01-02T01:30:00Z';
 const fixture={team:'DallasMavericks',gameDate:'01/01/2027',gameTime:'08:30(ET)',matchup:'DAL@HOU',submission:'SUBMITTED'};
 const report={sha256:'a'.repeat(64),url:'https://ak-static.cms.nba.com/referee/injury/Injury-Report_2027-01-01_07_15PM.pdf',
  publishedAt:'2027-01-02T00:15:00Z',retrievedAt:'2027-01-02T00:23:00Z',
  rows:['Irving,Kyrie','Washington,P.J.','Lawal,Tobi','Howard,Jett','LivelyII,Dereck','Flagg,Cooper','Gafford,Daniel','Martin,Caleb']
   .map((player,i)=>({...fixture,player,status:i<5?'Out':'Doubtful'}))};
 const request={team:'DAL',matchup:'DAL@HOU',start:startsAt};
 const players=teamAbsences(request,report,now);
 assert.equal(players.length,8);
 assert.equal(teamAbsences({...request,team:'HOU'},report,now),null);
 assert.equal(teamAbsences(request,report,now+660000),null);
 const availability={incomplete:false,players,expiresAt:now+500000};
 const game={home:'HOU',away:'DAL',startsAt,decision:'AVOID',availability,projectedHomeSpread:1.5,
  projectedHomeMargin:-1.5,projectedTotal:224,homeWinProbability:.445,awayWinProbability:.555};
 for(const [marketType,side,line] of [['moneyline','AWAY',null],['moneyline','HOME',null],['spread','AWAY',5.5],['total','OVER',211.5]]){
  const quote={kind:'games',sport:'NBA',eventID:'dalhou',period:'game',lineType:'MAIN',freshness:'CURRENT',available:true,
   home:'HOU',away:'DAL',startsAt,priceCheck:{status:'COMPARABLE'},marketType,side,line,market:.152,odds:530};
  const r=withGameEstimate(quote,[game]);
  assert.match(nbaGameHold(r,now),/AVOID.*DAL · 5 out.*Cooper Flagg/);
  const rank=patch=>rankGamePicks([{...r,...patch}],[],now).length;
  assert.equal(rank({}),0);
  const clean={...availability,players:[]};
  assert.equal(rank({availability:clean}),0);
  assert.equal(rank({forecastDecision:'WATCH',availability:clean}),1);
  for(const subset of [players.slice(0,3),players.slice(5),[{team:'HOU',name:'Test',status:'Questionable'}]]){
   assert.equal(rank({forecastDecision:'WATCH',availability:{...availability,players:subset}}),0);
  }
 }
});
