import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeResearch} from '../../sharp-service/research-data.js';
import {rankEdges} from '../../sharp-service/board-edges.js';
import {playContext} from '../../sharp-service/play-context.js';
import {buildMatchupEvidence} from '../../sharp-service/matchup-evidence.js';
const now=Date.now(),stamp=new Date(now).toISOString(),startsAt=new Date(now+3600000).toISOString();
const quote={line:3.5,odds:-110,available:true,updatedAt:stamp,period:'game'};
const side={books:{draftkings:quote}};
const fixture={contract:'nba-multibook-research-v1',generatedAt:stamp,source:'SharpAPI',events:[{
 eventID:'test',startsAt,matchup:{home:{name:'Boston Celtics'},away:{name:'Miami Heat'}},players:[{
  prop:{playerName:'Test Player',period:'game',statID:'rebounds',over:side,under:side},
  rosterLabel:{team:'Boston Celtics',position:'PG',expiresAt:startsAt},
  historyMatch:{source:'ESPN_GAME_LOG',team:'Boston Celtics',asOf:now},playerSample:[5,6,4,2,5,5]
 }]
}]};
const [row]=normalizeResearch(fixture,'NBA',now);
const rank=(rows,time=now)=>rankEdges({state:{rows}},'NBA',time);
test('one positive gap per player with evidence, sorted by gap',()=>{
 const picks=rank([row,{...row,player:'Other Player',playerSample:[5,6,4,4,5,5]},{...row,marketType:'assists'}]);
 assert.deepEqual(picks.map(p=>p.gap),[.375,.25]);
 assert.match(playContext(picks[1].r).why,/5 of 6/);
 assert.equal(picks[1].r.productionEligible,false);
});
test('exclude stale, unavailable, disputed, unmatched and prior season lines',()=>{
 for(const patch of [{available:false},{quoteConflict:true},{scheduleConflict:true},{period:'1h'},{oppositeQuote:null},{startsAt:stamp},{historyMatch:{...row.historyMatch,season:'2025'}},{matchupIdentityStatus:'CONFLICT'},{propReadiness:{availability:{status:'OUT'}}}])
  assert.equal(rank([{...row,...patch}]).length,0,JSON.stringify(patch));
 assert.equal(rank([row],now+310000).length,0);
});
test('display-only roster link requires fresh, consistent evidence',()=>{
 const label=patch=>buildMatchupEvidence({...row,...patch},{sport:'NBA',now}).identity;
 assert.match(label({}),/Miami Heat · PG · Roster match only/);
 for(const patch of [{rosterLabel:{...row.rosterLabel,expiresAt:stamp}},{verifiedTeam:'Miami Heat'},{matchupIdentityStatus:'CONFLICT'},{scheduleConflict:true}])assert.doesNotMatch(label(patch),/Miami Heat/);
 assert.equal(row.matchupIdentityStatus,'UNVERIFIED');
});
test('a game needs the exact forecast and both current outcomes',()=>{
 const prices=['home','away'].map(side=>({...quote,side,line:null}));
 const game={kind:'games',league:'NBA',sport:'NBA',side:'HOME',marketType:'moneyline',period:'game',lineType:'MAIN',
  home:row.home,away:row.away,player:row.home,startsAt,eventID:'test',book:'draftkings',odds:-110,available:true,
  updatedAt:stamp,generatedAt:stamp,priceQuote:prices[0],outcomeQuotes:prices,priceCheck:{}};
 const forecast={decision:'WATCH',availability:{incomplete:false,players:[],expiresAt:now+60000},home:'BOS',away:'MIA',homeWinProbability:.64,awayWinProbability:.36,startsAt};
 const preview=(q,g)=>rankEdges({state:{rows:[q]},games:[g]},'NBA',now);
 assert.equal(preview(game,forecast)[0].r.model,.64);
 for(const patch of [{decision:'AVOID'},{decision:undefined},{availability:null},
  {availability:{...forecast.availability,incomplete:true}},
  {availability:{...forecast.availability,expiresAt:now}},
  {availability:{...forecast.availability,players:[{team:'BOS',name:'Player',status:'Doubtful'}]}}]){
  assert.equal(preview(game,{...forecast,...patch}).length,0);
 }
 assert.equal(preview({...game,outcomeQuotes:prices.slice(0,1)},forecast).length,0);
 assert.equal(preview(game,{...forecast,startsAt:stamp}).length,0);
});
test('NFL comparisons retain their own player and exact line',()=>{
 const data=structuredClone(fixture),event=data.events[0],player=event.players[0];
 event.matchup={home:{name:'Buffalo Bills'},away:{name:'Miami Dolphins'}};
 player.prop.statID='receptions';
 player.rosterLabel={team:'Buffalo Bills',position:'WR',expiresAt:startsAt};
 player.historyMatch.team='Buffalo Bills';
 const [q]=normalizeResearch({...data,contract:'nfl-multibook-research-v1',candidates:[]},'NFL',now);
 const picks=rankEdges({state:{rows:[q]}},'NFL',now);
 assert.equal(picks[0].r.id,q.id);
 assert.equal(picks[0].gap,.25);
});
