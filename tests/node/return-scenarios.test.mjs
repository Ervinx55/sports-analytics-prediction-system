import test from 'node:test';
import assert from 'node:assert/strict';
import {supplementalEstimate} from '../../sharp-service/research-estimates.js';
import {backfieldRoles as rolesForGame} from '../../sharp-service/lib/prop-recovery.js';

const now=Date.parse('2026-12-25T20:00:00Z');
const estimate=row=>supplementalEstimate(row,null,now);
const base={sport:'NBA',home:'Minnesota Timberwolves',away:'Oklahoma City Thunder',player:'Donte DiVincenzo',
 startsAt:'2026-12-26T01:00:00Z',line:8.5,side:'OVER',marketType:'points',period:'game',lineType:'MAIN',
 provider:'SharpAPI',available:true,freshness:'CURRENT',market:.48,priceCheck:{status:'COMPARABLE'},
 matchupIdentityStatus:'UNVERIFIED',playerSample:Array(12).fill(12),
 historyMatch:{source:'ESPN_GAME_LOG',athlete:'3934673',asOf:now,team:'MIN',season:'2025-26',
 minutesPlayed:Array(12).fill(30),threes:Array(12).fill(3)}};
function verify(row){
 const over=estimate(row),under=estimate({...row,side:'UNDER'});
 assert.match(over.returnLabel,/Return scenario/);
 assert.equal(over.productionEligible,false);
 assert.equal(over.productionWeight,0);
 assert.ok(over.model>0&&over.model<1);
 assert.ok(Math.abs(over.model+under.model-1)<1e-10);
 assert.equal(estimate({...row,market:.81}).model,over.model);
 assert.equal(estimate({...row,freshness:'STALE'}).model,undefined);
 assert.equal(estimate({...row,quoteConflict:true}).model,undefined);
 for(const change of [{away:'Other'},{player:'Somebody Else'},{startsAt:'2026-12-27T01:00:00Z'},
   {historyMatch:{...row.historyMatch,athlete:'00'}},{lineType:'ALTERNATE'},
   {propReadiness:{availability:{status:'OUT'}}}]){
  assert.equal(estimate({...row,...change}).returnLabel,undefined);
 }
}
test('minutes model binds only to the return game and responds to volume',()=>{
 verify(base);
 verify({...base,marketType:'threePointersMade',playerSample:base.historyMatch.threes,line:1.5});
 assert.ok(estimate({...base,historyMatch:{...base.historyMatch,minutesPlayed:Array(12).fill(40)}}).model<estimate(base).model);
});
const backfieldRoles=(rows,market)=>rolesForGame(rows,market,{team:'SEA',opponent:'LA',season:2026});
const stats=Array.from({length:8},(_,i)=>[0,1].map(j=>({season:2026,season_type:'REG',week:i+1,
 game_id:String(i),player_id:String(j),position:'RB',team:i<4?'SEA':'SF',opponent_team:i<4?'CHI':'LA',
 carries:j?5:12,targets:2,rushing_yards:j?15:44,receptions:j?0:3,receiving_yards:j?0:16}))).flat();
test('Seattle role model uses team and opponent evidence from valid regular-season weeks',()=>{
 for(const [marketType,line] of [['receiving_yards',4.5],['rushing_yards',25.5],['receiving_receptions',1.5]]){
  const roles=backfieldRoles([...stats,{...stats[0],week:19}],marketType);
  assert.equal(roles.lead.length,8);
  assert.equal(backfieldRoles([...stats,stats[0]],marketType),undefined);
  assert.equal(backfieldRoles(stats.map(r=>({...r,team:'SEA'})),marketType),undefined);
  verify({...base,sport:'NFL',home:'Seattle Seahawks',away:'Los Angeles Rams',player:'Joe Mixon',
   marketType,line,startsAt:'2026-12-26T01:15:00Z',historyMatch:{source:'ESPN_GAME_LOG',athlete:'3116385',
   team:'Previous team',rosterTeam:'SEA',roles,season:2024,asOf:now}});
 }
});
