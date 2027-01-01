import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTeamScoringContext} from '../../sharp-service/lib/team-scoring-context.js';
import {availableMeetings,matchupEvidenceHtml} from '../../sharp-service/matchup-evidence.js';
import {withGameEstimate} from '../../sharp-service/nba-game-lines.js';
import {attachReviewedMatchups} from '../../sharp-service/handlers/reviewed-picks.js';
const now=Date.parse('2026-12-31T18:00:00Z'),cutoffAt=new Date(now).toISOString(),startsAt='2026-12-31T23:00:00Z';
const team=teamId=>({teamId,teamName:teamId});
const event={eventId:'target',startsAt,away:team('NYK'),home:team('PHX')};
const old={eventId:'old',home:'NYK',away:'PHX',homeScore:110,awayScore:105,startsAt:'2026-12-20T22:00:00Z',completed:true};
const games=[old,old,{...old,eventId:'other',away:'DEN'},{...old,eventId:'late',observedAt:startsAt},
 {...old,eventId:'incomplete',completed:false},{...old,eventId:'future',startsAt}];
const teamScoringContext=buildTeamScoringContext({sport:'NBA',event,games,cutoffAt});
const row={sport:'NBA',kind:'games',eventID:'target',startsAt,away:'NYK',home:'PHX',marketType:'total',side:'OVER',line:215,period:'game',teamScoringContext};
test('only completed prior exact meetings, venue normalized and repriced per selection',()=>{
 const before=JSON.stringify(row);
 assert.match(availableMeetings(row,now),/1 archived game .*small sample.*110–105.*1 pushed/);
 assert.match(matchupEvidenceHtml({...row,line:214.5},{now}),/1 hit/);
 assert.match(availableMeetings({...row,marketType:'spread',side:'AWAY',line:-6},now),/1 missed/);
 assert.match(availableMeetings({...row,marketType:'moneyline',side:'AWAY',line:null},now),/1 hit/);
 assert.equal(JSON.stringify(row),before);
 for(const patch of [{eventID:'x'},{sport:'NFL'},{period:'1h'},{home:'UTA'},{startsAt:cutoffAt},{playerID:'P'}])
  assert.equal(availableMeetings({...row,...patch},now),null);
});
test('unique provider match keeps a quote linked to its original forecast',()=>{
 const quote={...row,eventID:'quote',teamScoringContext:null,available:true};
 const forecast={...row,eventId:'target',projectedTotal:211};
 assert.match(availableMeetings(withGameEstimate(quote,[forecast]),now),/110–105/);
 assert.equal(availableMeetings(withGameEstimate(quote,[forecast,forecast]),now),null);
});
test('reviewed games require archived final, matching receipt and target teams',()=>{
 const [teamId,opponentTeamId]=['NEW_YORK_KNICKS_NBA','PHOENIX_SUNS_NBA'];
 const body={sport:'NBA',picks:[{eventId:'target',startsAt,matchup:'NYK at PHX',marketType:'moneyline',side:'HOME'}]};
 const summary={id:'sgo:old',startsAt:old.startsAt,observedAt:cutoffAt,teams:[{id:teamId,points:110},{id:opponentTeamId,points:105}],backupEvidence:{sourceSha256:'abc',bdlGameID:1,retrievedAt:cutoffAt}};
 const snapshot={targets:[{teamId,opponentTeamId,eventID:'target',startsAt}],history:[{summary,raw:{status:'Final',id:1},archiveSha256:'abc'}]};
 const result=()=>attachReviewedMatchups(body,snapshot,now).picks[0];
 assert.match(availableMeetings(result(),now,'NBA'),/1 missed/);
 snapshot.history[0].raw.status='Live';
 assert.deepEqual(result(),body.picks[0]);
});
