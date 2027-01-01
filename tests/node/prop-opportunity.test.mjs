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
  assert.equal(reviewedProp(row,{...e,[k]:sample},now).decision,'PASS');
 }
 assert.equal(reviewedProp(row,null,now).decision,'PASS');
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
    assert.equal(reviewedProp(row,{...e,...patch},now).decision,'PASS',JSON.stringify(patch));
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
  delete e.season[metric];assert.equal(reviewedProp(row,e,now).decision,sport==='NBA'?'PASS':'WATCH');
 }
});
test('live response redacts raw checks and ignores injected clearance',()=>{
 const row={...pick,status:'PLAY',market:pick.marketType,eventID:pick.eventId,playerID:pick.playerId,modelProbability:.65,opportunityCheck:{status:'VERIFIED'}};
 assert.equal(liveProp(row,now).opportunityCheck.status,'PASS');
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

test('George: PG assists must clear every defensive window, even with favorable volume',()=>{
 const row={...pick,playerId:'GEORGE',marketType:'assists'};
 for(const window of ['last5','last10','season']){
  const e=review(row);
  e.defense.assists[window].rank=5;
  assert.equal(reviewedProp(row,e,now).decision,'AVOID');
  delete e.defense.assists[window];
  assert.equal(reviewedProp(row,e,now).decision,'PASS');
 }
 const e=review(row);
 e.defense.assists.position='SG';
 assert.equal(reviewedProp(row,e,now).decision,'PASS');
});
test('Ingram: expanded role vetoes an under, as does a bottom-five defense',()=>{
 const row={...pick,playerId:'INGRAM',marketType:'points',side:'UNDER'};
 const e=review(row);
 e.rotation.change='expanded';
 assert.equal(reviewedProp(row,e,now).decision,'AVOID');
 e.rotation.change='stable';
 e.defense.points.last10.rank=26;
 assert.equal(reviewedProp(row,e,now).decision,'AVOID');
});
test('Missing, stale, mismatched or malformed evidence never clears a BUY',()=>{
 for(const key of ['roster','defense','headToHead','pricing','forecast','rotation','counterargument']){
  const e=review(pick); delete e[key];
  assert.equal(reviewedProp(pick,e,now).decision,'PASS',key);
 }
 for(const change of [
  e=>e.pricing.line++,e=>e.forecast.side='UNDER',e=>e.defense.rebounds.opponentTeamId='wrong',
  e=>e.roster.asOf=stamp(-600000),e=>e.headToHead.status='REVIEWED',
  e=>e.checked.rest=false,e=>e.checked.travel=false,e=>e.defense.rebounds.season.rank=31
 ]){
  const e=review(pick);change(e);
  assert.equal(reviewedProp(pick,e,now).decision,'PASS');
 }
});
test('H2H requires dated comparable context and expires with the oldest evidence',()=>{
 const e=review(pick);
 const game={startsAt:stamp(-86400000),role:'starter',minutes:32,value:7,comparableLineup:true};
 Object.assign(e.headToHead,{status:'REVIEWED',games:[game],asOf:stamp(-590000)});
 assert.equal(reviewedProp(pick,e,now).opportunityCheck.expiresAt,stamp(10000));
 e.headToHead.games.push(game);
 assert.equal(reviewedProp(pick,e,now).decision,'PASS');
});
