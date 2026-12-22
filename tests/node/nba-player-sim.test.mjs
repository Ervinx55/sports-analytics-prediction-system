import test from 'node:test';
import assert from 'node:assert/strict';
import {indexSeason,context,simulate,project} from '../../sharp-service/lib/nba-player-sim.js';
import {eligible,replay,chooseSide} from '../../scripts/research/nba-player-sim.mjs';

const home='1610612737',away='1610612738',day=86400000;
const r={game:1,player:'A_PLAYER_1_NBA',team:'ATLANTA_HAWKS_NBA',opponent:'BOSTON_CELTICS_NBA',
 stat:'assists',side:'OVER',line:4.5,tip:Date.parse('2026-11-26T00:30Z'),model:.61,fair:.5,mins:32,
 odds:-110,opposite:-110,feed:5,status:'PASS'};
r.issued=r.forecast=r.quote=r.otherQuote=r.tip-60000;
function season(){
 const d={schedule:[],team_game_logs:[],player_game_logs:[],player_seasons:[{name:'A. Player',player_id:'a'}],injury_report:[]};
 for(let i=0;i<8;i++){
  const game_id=String(i);
  d.schedule.push({game_id,tip:r.tip-i*day,home_team_id:home,away_team_id:away});
  for(const team_id of [home,away])d.team_game_logs.push({game_id,team_id,pts:team_id===home?115:109,pace:100,poss:100,fga:87,fgm:41});
  for(const player_id of ['a','b'])d.player_game_logs.push({game_id,team_id:home,player_id,mp:31,pts:17,poss:63,fga:12,fgm:6,fg3a:5,fg3m:2,fta:4,ftm:3,ast:5,reb:6,tov:2});
 }
 return d;
}
test('excludes current outcomes, late injury reports and ambiguous identity',()=>{
 const d=season(),base=context(indexSeason(d),r);
 d.player_game_logs[0].ast=30;d.team_game_logs[0].pts=160;
 d.injury_report.push({game_id:'0',team_id:home,player_id:'b',stamp:r.issued+1,status:'Out'});
 assert.deepEqual(context(indexSeason(d),r),base);
 d.injury_report[0].stamp=r.issued-1;
 assert.ok(context(indexSeason(d),r).missingUsage>0);
 d.player_seasons.push({name:'A Player',player_id:'b'});
 assert.equal(context(indexSeason(d),r),null);
});
test('deterministic simulation returns complementary probabilities for each market',()=>{
 const c=context(indexSeason(season()),r);
 const sim=simulate(c,300);
 assert.deepEqual(sim,simulate(c,300));
 assert.ok(sim.blowout>0&&sim.blowout<1);
 for(const stat of ['points','assists','rebounds']){
  const p=project(sim,stat,'OVER',4.5),q=project(sim,stat,'UNDER',4.5);
  assert.equal(p.probability+q.probability,1);
  assert.equal(p.productionEligible,false);
  assert.ok(p.mean>0);
 }
 assert.throws(()=>project(sim,'points','OVER',5));
});
test('rejects mismatched prices and repeated picks and uses final scores for both models',()=>{
 assert.ok(eligible(r));
 for(const patch of [{opposite:0},{fair:.56},{quote:r.issued-61000},{otherQuote:r.issued+10},{line:4}])
  assert.equal(eligible({...r,...patch}),false);
 const index=indexSeason(season());
 assert.throws(()=>replay(index,[r,r],200),/Repeated/);
 const result=replay(index,[{...r,feed:3}],200);
 assert.equal(result.overall.model.wins,1);
 assert.equal(result.feed.model.wins,0);
 assert.equal(result.feedDifferences,1);
 assert.equal(result.overall.fair.roi,null);
});

test('the alternate side uses the opposite price without inspecting outcomes',()=>{
 const p={...r,odds:-150,opposite:120,fair:.57,sim:.35};
 const q=chooseSide(p);
 assert.equal(q.side,'UNDER');
 assert.equal(q.odds,120);
 assert.equal(q.sim,.65);
 assert.equal(chooseSide({...p,actual:0}).side,q.side);
 assert.equal(chooseSide({...p,sim:.56}).side,'OVER');
});
