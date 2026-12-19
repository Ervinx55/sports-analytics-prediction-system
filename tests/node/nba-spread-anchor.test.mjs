import test from 'node:test';
import assert from 'node:assert/strict';
import {anchorProjection} from '../../sharp-service/lib/nba-spread-anchor.js';

const game={home:'HOU',away:'LAL',start:'2026-12-10T01:00:00Z',open:-3,independent:6,
 published:'2026-12-10T00:45:00Z'};
const quote=(time,line)=>({t:time,ht:time,atime:time,h:'HOU',a:'LAL',tip:game.start,
 line,opposite:-line,ho:-110,ao:-110});
const early=quote('2026-12-09T20:00:00Z',-2);
const late=quote('2026-12-10T00:54:00Z',-4);
test('applies same-book change to signed opener, independently of quote order',()=>{
 const p=anchorProjection(game,[late,early]);
 assert.equal(p.move,2);
 assert.ok(Math.abs(p.margin-(.714098*5+.285902*6))<1e-10);
 assert.equal(p.homeSpread,-p.margin);
 assert.equal(p.productionEligible,false);
 assert.equal(anchorProjection(game,[early,{...late,line:-2,opposite:2}]).move,0);
 assert.equal(anchorProjection(game,[early,{...late,line:1,opposite:-1}]).move,-3);
});
test('rejects stale, future, mismatched, unpaired and too-close observations',()=>{
 for(const patch of [{h:'DAL'},{a:'DEN'},{opposite:4.5},{ho:0},{ao:null},{tip:'2026-12-11T01:00:00Z'},
  {ht:'2026-12-10T00:55:00Z'},{atime:'2026-12-10T00:51:00Z'},
  quote('2026-12-10T00:44:59Z',-3),quote('2026-12-10T00:55:01Z',-3)]){
  const p=anchorProjection(game,[early,{...late,...patch}]);
  assert.equal(p.covered,false);
  assert.equal(p.move,null);
  assert.equal(p.anchored,p.margin);
 }
 assert.equal(anchorProjection(game,[quote('2026-12-10T00:29:00Z',-3),late]).covered,false);
});
test('no close leakage, no substituted opener or late injury reports',()=>{
 const p=anchorProjection(game);
 assert.deepEqual(anchorProjection({...game,close:-20,actual:-10}),p);
 assert.ok(Math.abs(p.margin-(.714098*3+.285902*6))<1e-9);
 for(const patch of [{open:null},{open:1.25},{start:null},{published:game.start},{independent:NaN}]){
  assert.equal(anchorProjection({...game,...patch}),null);
 }
});
