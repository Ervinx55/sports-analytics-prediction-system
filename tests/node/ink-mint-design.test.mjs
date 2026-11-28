import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewedRisk,reviewedPlayerTeam} from '../../sharp-service/ink-mint-display.js';
const file=p=>readFileSync(new URL('../../sharp-service/'+p,import.meta.url),'utf8');
test('all shipped pages link shared Ink + Mint theme and favicon',()=>{
 for(const name of ['index','nba','nfl','research','dashboard','edge-vnext','crypto']){
  const html=file(name+'.html');
  assert.match(html,/href="\/ink-mint.css"/,name);
  assert.match(html,/href="\/assets\/edge-lab\/cut-edge-icon.svg"/,name);
  if(name!=='index') assert.match(html,/src="\/assets\/edge-lab\/cut-edge-wordmark.svg"/,name);
 }
 assert.match(file('ink-mint.css'),/#111419/);
 assert.match(file('ink-mint.css'),/#aee0c5/);
 assert.match(file('ink-mint.css'),/#ff8585/);
});
test('explicit public risk is extracted without presenting unrelated text as risk',()=>{
 assert.equal(reviewedRisk('Good role. Risk: Limited work. Check actives.'),'Limited work.');
 assert.equal(reviewedRisk('Risk: 3.5 was the prior quote. Exact line only.'),'3.5 was the prior quote.');
 assert.equal(reviewedRisk('Good role; will change if he sits.'),null);
});
test('player team needs exact sport, event, player and start and cannot use opponent',()=>{
 const startsAt='2026-11-29T18:00:00.000Z', pick={sport:'NFL',eventId:'event',playerId:'player',startsAt,matchup:'New York Jets at Miami Dolphins'};
 const binding={contract:'sgo-event-roster-v1',sport:'NFL',eventID:'event',playerID:'player',startsAt,teamId:'NEW_YORK_JETS_NFL',opponentTeamId:'MIAMI_DOLPHINS_NFL'};
 assert.equal(reviewedPlayerTeam({...pick,explanationBinding:binding})?.abbreviation,'NYJ');
 assert.equal(reviewedPlayerTeam({...pick,explanationBinding:{...binding,playerID:'someone else'}}),null);
 assert.equal(reviewedPlayerTeam({...pick,explanationBinding:{...binding,teamId:'BUFFALO_BILLS_NFL'}}),null);
 assert.equal(reviewedPlayerTeam({...pick,explanationBinding:{...binding,startsAt:'2026-11-30T18:00:00.000Z'}}),null);
 assert.equal(reviewedPlayerTeam(pick),null);
});
