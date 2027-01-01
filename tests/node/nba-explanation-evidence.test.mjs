import test from 'node:test';
import assert from 'node:assert/strict';
import {explanationContext} from '../../sharp-service/lib/nba-explanation-evidence.js';
const cutoff='2026-11-11T12:00:00Z';
function fixture(){return {history:Array.from({length:3},(_,i)=>({summary:{id:'sgo:'+i,startsAt:`2026-11-0${i+1}T00:00:00Z`,observedAt:'2026-11-10T00:00:00Z',teams:[{id:'A',points:100,possessions:100},{id:'B',points:90,possessions:100}],players:Array.from({length:10},(_,j)=>({id:'p'+j,teamId:j<5?'A':'B',minutes:48,points:j<5?20:18,rebounds:4,assists:3})),backupEvidence:{bdlGameID:i,sourceSha256:'hash',retrievedAt:'2026-11-10T00:00:00Z',playerCrosswalk:Array.from({length:10},(_,j)=>({bdlPlayerID:j,sgoPlayerID:'p'+j,teamId:j<5?'A':'B'}))}},archiveSha256:'hash',raw:{id:i,status:'Final',home_team:{players:Array.from({length:5},(_,j)=>({player:{id:j,position:'G'},min:'48:00',pts:20,reb:4,ast:3,fga:10,fta:0,turnover:0}))},visitor_team:{players:Array.from({length:5},(_,j)=>({player:{id:j+5,position:'G'},min:'48:00',pts:18,reb:4,ast:3,fga:10,fta:0,turnover:0}))}}}))};}
const target={eventID:'sgo:next',playerID:'p0',teamId:'A',opponentTeamId:'B',startsAt:'2026-11-12T00:00:00Z'};
test('recorded official adjudication repairs only its exact original game/player/stat',()=>{for(const mismatch of [false,true]){const s=fixture();for(const h of s.history){h.raw.home_team.players[1].reb=5;h.summary.backupEvidence.officialBilateralAdjudication={eventID:h.summary.id.slice(4),bdlGameID:h.raw.id,startsAt:h.summary.startsAt,source:'https://www.nba.com/game/0022600001/box-score',officialGameID:'0022600001',sourceSha256:'a'.repeat(64),sourceFingerprint:'b'.repeat(64),contract:'c'.repeat(64),originalProvidersPreserved:true,home:'A',away:'B',corrections:[{provider:'BALLDONTLIE',playerID:1,teamID:'A',fields:{reb:[mismatch?99:5,4]}}]};}const before=JSON.stringify(s),c=explanationContext(s,target,'points',cutoff);assert.equal(c.features.defenseVsPosition.value,mismatch?null:20);assert.equal(JSON.stringify(s),before);}});
test('accepted provider-native IDs complete the roster without name matching',()=>{const s=fixture();for(const h of s.history){h.summary.sourceContract='sgo-nba-bdl-backup-v1';h.summary.players[1].id='bdl:1';h.summary.backupEvidence.playerCrosswalk=h.summary.backupEvidence.playerCrosswalk.filter(x=>x.bdlPlayerID!==1);}const c=explanationContext(s,target,'points',cutoff);assert.equal(c.features.historicalUsage.value,20);assert.equal(c.features.defenseVsPosition.value,20);});
test('native identity cannot bypass a wrong team or missing accepted contract',()=>{for(const wrongTeam of [true,false]){const s=fixture();for(const h of s.history){h.summary.sourceContract=wrongTeam?'sgo-nba-bdl-backup-v1':'unknown';h.summary.players[1].id='bdl:1';if(wrongTeam)h.summary.players[1].teamId='B';h.summary.backupEvidence.playerCrosswalk=h.summary.backupEvidence.playerCrosswalk.filter(x=>x.bdlPlayerID!==1);}assert.equal(explanationContext(s,target,'points',cutoff).features.historicalUsage.value,null);}});
test('one-second tolerance uses exact seconds; larger discrepancies remain blocked',()=>{for(const seconds of [1,2]){const s=fixture();for(const h of s.history){h.summary.players[1].minutes=30+47/60;h.raw.home_team.players[1].min=seconds===1?'30:46':'30:45';}const c=explanationContext(s,target,'points',cutoff);assert.equal(c.features.defenseVsPosition.value!==null,seconds===1);}});
test('specific archived positions remain recognized without guessing a broad position',()=>{const s=fixture();for(const h of s.history)h.raw.home_team.players[1].player.position='SG';assert.equal(explanationContext(s,target,'points',cutoff).features.defenseVsPosition.sampleCount,12);});
test('computes explanation-only defense, listed-position allowance and usage without mutation',()=>{const s=fixture(),before=JSON.stringify(s),c=explanationContext(s,target,'points',cutoff);assert.equal(c.features.opponentDefensiveRating.value,100);assert.equal(c.features.defenseVsPosition.value,20);assert.equal(c.features.historicalUsage.value,20);assert.equal(c.productionWeight,0);assert.equal(JSON.stringify(s),before);});
test('future, target and insufficient history do not yield evidence',()=>{const s=fixture();s.history[0].summary.id=target.eventID;assert.equal(explanationContext(s,target,'points',cutoff).features.historicalUsage.value,null);});
test('hash mismatch and conflicting player totals fail unavailable',()=>{const s=fixture();s.history[0].archiveSha256='wrong';s.history[1].raw.home_team.players[0].pts=99;const c=explanationContext(s,target,'points',cutoff);assert.equal(c.features.historicalUsage.value,null);assert.equal(c.features.opponentDefensiveRating.value,100);});
test('unknown position and unknown market cannot manufacture DvP',()=>{const s=fixture();for(const h of s.history)h.raw.home_team.players[0].player.position='';assert.equal(explanationContext(s,target,'points',cutoff).features.defenseVsPosition.value,null);assert.equal(explanationContext(fixture(),target,'steals',cutoff).features.defenseVsPosition.value,null);});
test('DvP cannot silently omit a conflicting same-position player',()=>{const s=fixture();for(const h of s.history)h.raw.home_team.players[1].pts=99;assert.equal(explanationContext(s,target,'points',cutoff).features.defenseVsPosition.value,null);});
test('usage rejects an unmapped extra positive-minute archived player',()=>{const s=fixture();for(const h of s.history)h.raw.home_team.players.push({...h.raw.home_team.players[0],player:{id:999,position:'G'}});assert.equal(explanationContext(s,target,'points',cutoff).features.historicalUsage.value,null);});



test('head-to-head uses same-team, verified prior meetings only, newest first',()=>{
 const s=fixture();
 s.history.push(s.history[0]);
 const games=(market,t=target)=>explanationContext(s,t,market,cutoff).headToHead.games;
 assert.deepEqual(games('pra').map(g=>g.value),[27,27,27]);
 assert.equal(games('rebounds')[0].startsAt,'2026-11-03T00:00:00Z');
 assert.equal(games('rebounds')[0].minutes,48);
 assert.deepEqual(games('threes'),[]);
 for(const patch of [{playerID:'unknown'},{teamId:'C'},{opponentTeamId:'C'}])assert.deepEqual(games('points',{...target,...patch}),[]);
 assert.equal(games('points',{...target,eventID:'sgo:0'}).length,2);
 assert.equal(games('points',{...target,startsAt:'2026-11-09T00:00:00Z'}).length,0);
});
test('exclude zero minutes, unreconciled totals, and post-cutoff data',()=>{
 const s=fixture();
 s.history[0].summary.players[0].minutes=0;s.history[0].raw.home_team.players[0].min='0:00';
 s.history[1].raw.home_team.players[0].reb=9;
 s.history[2].summary.observedAt='2026-11-15T00:00:00Z';
 assert.deepEqual(explanationContext(s,target,'rebounds',cutoff).headToHead.games,[]);
});
