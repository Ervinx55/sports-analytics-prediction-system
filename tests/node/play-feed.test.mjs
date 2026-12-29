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
