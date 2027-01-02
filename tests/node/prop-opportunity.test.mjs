import test from 'node:test';
import assert from 'node:assert/strict';
import {liveProp,reviewedProp} from '../../sharp-service/lib/prop-opportunity.js';
import {headToHeadText} from '../../sharp-service/matchup-evidence.js';
import {evidence} from './prop-opportunity-fixture.mjs';
const now=Date.parse('2026-12-31T23:15:00Z');
const stamp=offset=>new Date(now+offset).toISOString();
const pick={decision:'BUY',sport:'NBA',playerId:'JOSH_HART_1_NBA',eventId:'fixture',startsAt:stamp(900000),
 marketType:'rebounds',marketScope:'FULL_GAME',line:5.5,side:'OVER',book:'fixture',odds:-110,issuedAt:stamp(-1000)};
const review=p=>evidence({...p,player_id:p.playerId,event_id:p.eventId,starts_at:p.startsAt,market_type:p.marketType,market_scope:p.marketScope,issued_at:p.issuedAt});
test('Hart 6+ cannot clear on minutes, five hits or head-to-head results alone',()=>{
 const row={...pick,hitRate:1,minutes:34,headToHead:{hits:5}};
 const e=review(row);
 for(const k of ['last5','last10','season']){
  const sample={...e[k]};delete sample.reboundChances;
  assert.equal(reviewedProp(row,{...e,[k]:sample},now).decision,'WATCH');
 }
 assert.equal(reviewedProp(row,null,now).decision,'WATCH');
 assert.equal(row.decision,'BUY');
});
test('only exact current opportunity evidence can retain BUY, for either side',()=>{
 for(const side of ['OVER','UNDER']){
  const row={...pick,side},e=review(row);
  const good=reviewedProp(row,e,now);
  assert.equal(good.decision,'BUY');assert.ok(!JSON.stringify(good).includes('private fixture'));
  for(const patch of [{eventId:'wrong'},{playerId:'wrong'},{odds:100},{line:6.5},{book:'other'},{marketScope:'FIRST_HALF'},
    {asOf:stamp(-600000)},{confirmedAt:stamp(1)},{availability:undefined,injuries:[]},{source:''},{confirmedRole:'projected'},
    {last10:{...e.last10,conversionRate:1.2}},{checked:{...e.checked,competition:false}},{sharpOppositeOdds:null}]){
    assert.equal(reviewedProp(row,{...e,...patch},now).decision,'WATCH',JSON.stringify(patch));
  }
  for(const patch of [{matchup:'adverse'},{availability:'OUT'},{opportunity:'adverse'},{modelProbability:.51}]){
   assert.equal(reviewedProp(row,{...e,...patch},now).decision,'AVOID');
  }
  for(const decision of ['WATCH','AVOID','PASS','REVERSED'])assert.equal(reviewedProp({...row,decision},e,now).decision,decision);
  assert.equal(reviewedProp(row,null,Date.parse(row.startsAt)).decision,'BUY');
 }
});
test('every component required on combination and NFL props',()=>{
 for(const [sport,marketType,metric] of [['NBA','pra','potentialAssists'],['NBA','points_rebounds','usageRate'],
  ['NBA','threes','shotQuality'],['NFL','receiving_yards','routes'],['NFL','rushing_attempts','carries'],['NFL','passing_yards','pressureRate']]){
  const row={...pick,sport,marketType},e=review(row);
  assert.equal(reviewedProp(row,e,now).decision,'BUY');
  delete e.season[metric];assert.equal(reviewedProp(row,e,now).decision,'WATCH');
 }
});
test('live response redacts raw checks and ignores injected clearance',()=>{
 const row={...pick,status:'PLAY',market:pick.marketType,eventID:pick.eventId,playerID:pick.playerId,modelProbability:.65,opportunityCheck:{status:'VERIFIED'}};
 assert.equal(liveProp(row,now).opportunityCheck.status,'WATCH');
 const result=liveProp({...row,opportunityReview:review(pick)},now);
 assert.equal(result.opportunityCheck.status,'VERIFIED');assert.ok(!Object.hasOwn(result,'opportunityReview'));
});
test('head-to-head recomputes hits at each line, excludes other periods, conflicts and wrong players',()=>{
 const matchupIdentity={contract:'edge-matchup-identity-v1',sport:'NBA',playerID:pick.playerId,eventID:pick.eventId,
 startsAt:pick.startsAt,teamId:'NEW_YORK_KNICKS_NBA',opponentTeamId:'PHOENIX_SUNS_NBA'};
 const games=[5,6,9].map((value,i)=>({value,minutes:32,startsAt:stamp(-(i+1)*86400000)}));
 const row={...pick,context:{matchupIdentity,headToHead:{market:'rebounds',games}}};
 assert.match(headToHeadText(row,now),/2 hit, 1 missed, 0 pushed/);
 assert.match(headToHeadText({...row,side:'UNDER',line:6},now),/1 hit, 1 missed, 1 pushed/);
 for(const patch of [{playerId:'unknown'},{marketType:'points'},{marketScope:'FIRST_HALF'},{matchupIdentityStatus:'CONFLICT'}])
  assert.doesNotMatch(headToHeadText({...row,...patch},now),/hit,/);
});
