import test from 'node:test';
import assert from 'node:assert/strict';
import {contextFeatures,contextProjection,travel,playerRatings,matchup} from '../../sharp-service/lib/nba-spread-context.js';

const game={id:'next',season:2027,date:'2026-12-19',city:'Houston',home:'H',away:'A',
 start:'2026-12-20T00:00:00Z',published:'2026-12-19T23:45:00Z',
 reports:{H:{H0:'Out'},A:{A0:'Available'}}};
const box=t=>Array.from({length:8},(_,i)=>({id:t+i,minutes:30,impact:i===0?26:7,pm:0}));
const stats={pts:110,poss:100,fga:90,fgm:40,threeA:30,threeM:10,ftm:20,tov:12,orb:8,drb:30};
const history=[10,12,14,16,18].map(day=>({id:String(day),date:'2026-12-'+day,
 season:2027,home:'H',away:'A',city:'Dallas',teams:{H:box('H'),A:box('A')},
 stats:{H:stats,A:{...stats,pts:114,threeM:14}}}));

test('travel uses previous venue, recovery days and explicit missing data',()=>{
 const last={date:'2026-12-18',city:'Boston'};
 const burden=travel(game,last);
 assert.ok(burden>1.5&&burden<1.8);
 assert.equal(travel(game,{...last,date:'2026-12-17'}),burden/2);
 assert.equal(travel(game,{...last,date:'2026-12-15'}),0);
 assert.equal(travel(game,{...last,city:'Houston'}),0);
 assert.equal(travel(game,{...last,city:'Unknown'}),null);
});
test('more opponent three-point makes allowed increases expected scoring',()=>{
 const o={shots:90,two:.5,three:.36,mix:.45,ft:18};
 assert.ok(matchup(o,{...o,three:.40})>matchup(o,o));
});
test('player ratings use prior games only, injury changes the projected mix',()=>{
 const ratings=playerRatings(game,history,['H0','H1','new']);
 assert.ok(ratings.get('H0')>ratings.get('H1'));
 assert.equal(ratings.get('new'),0);
 const x=contextFeatures(game,history);
 assert.ok(x[0]<0&&x[1]<0);
 const reverse=contextFeatures({...game,home:'A',away:'H'},history);
 x.forEach((v,i)=>assert.ok(Math.abs(v+reverse[i])<1e-9));
 for(const invalid of [{date:game.date},{date:'2026-12-20'},{date:'2025-12-18'},{date:'2026-12-17',id:game.id}]){
  assert.deepEqual(contextFeatures(game,[...history,invalid]),x);
 }
 assert.throws(()=>contextFeatures(game,[...history,history[0]]),/Duplicate/);
});
test('missing reports disable player adjustment and never enable picks',()=>{
 const features=contextFeatures({...game,reports:{}},history);
 assert.deepEqual(features.slice(0,2),[0,0]);
 const x=[1,0,0,0,0,0];
 const p=contextProjection(x,null,features);
 assert.equal(p.adjustments.impact,0);
 assert.equal(p.homeSpread,-p.margin);
 assert.equal(p.productionEligible,false);
 assert.equal(contextProjection(x,null,[0,0,0,0,NaN]),null);
});
