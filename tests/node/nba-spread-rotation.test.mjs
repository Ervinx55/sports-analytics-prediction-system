import test from 'node:test';
import assert from 'node:assert/strict';
import {teamRotation,rotationFeatures,rotationProjection} from '../../sharp-service/lib/nba-spread-rotation.js';

const game={id:'next',season:2027,date:'2026-12-19',start:'2026-12-20T00:00:00Z',
 published:'2026-12-19T23:45:00Z',home:'H',away:'A',reports:{H:{p0:'Out'},A:{p0:'Available'}}};
const box=Array.from({length:9},(_,i)=>({id:'p'+i,minutes:i<8?30:0,impact:i===0?30:6,pm:0}));
const history=[10,12,14,16,18].map(d=>({id:String(d),date:'2026-12-'+d,
 season:2027,teams:{H:box,A:box}}));

test('reallocate a missing star within the regulation budget and reduce home margin',()=>{
 const {rotation}=teamRotation(game,'H',history);
 assert.equal(rotation.find(p=>p.id==='p0').minutes,0);
 assert.ok(rotation.every(p=>p.minutes<=40));
 assert.ok(Math.abs(rotation.reduce((s,p)=>s+p.minutes,0)-240)<1e-7);
 const z=rotationFeatures(game,history);
 const result=rotationProjection([1,0,0,0,0,0],z);
 assert.ok(result.margin<result.schedule);
 assert.equal(result.homeSpread,-result.margin);
 assert.equal(result.productionEligible,false);
 const reverse=rotationFeatures({...game,home:'A',away:'H'},history);
 z.forEach((v,i)=>assert.equal(v+reverse[i],0));
});
test('exclude target, same-day, future and previous season box scores',()=>{
 const source=history[0];
 const invalid=[{date:game.date},{date:'2026-12-20'},{season:2026},{id:game.id}];
 for(const fields of invalid){
  const extra={...source,id:'bad',...fields,teams:{H:[],A:[]}};
  assert.deepEqual(rotationFeatures(game,history),rotationFeatures(game,[extra,...history]));
 }
 assert.equal(rotationFeatures(game,[...history,source]),null);
});
test('stale, late, missing and partial reports retain the schedule forecast',()=>{
 for(const fields of [{published:game.start},{published:'2026-12-19T19:59:00Z'},
   {published:null},{reports:{H:{p0:'Available'}}},{reports:{...game.reports,H:{p0:'Unknown'}}}]){
  const z=rotationFeatures({...game,...fields},history);
  assert.equal(z,null);
  const result=rotationProjection([1,0,1,1,0,0],z);
  assert.equal(result.margin,result.schedule);
  assert.equal(result.covered,false);
 }
});
test('availability downweights uncertain minutes and recognizes explicit returns',()=>{
 const conditional=teamRotation({...game,reports:{H:{p0:'Questionable'}}},'H',history);
 assert.ok(conditional.rotation[0].minutes>0&&conditional.rotation[0].minutes<30);
 const older=[1,3,5].map(d=>({id:String(d),date:'2026-12-0'+d,season:2027,teams:{H:box}}));
 const recent=history.map(g=>({...g,teams:{H:box.map((p,i)=>({...p,minutes:i===0?0:30}))}}));
 const result=teamRotation({...game,reports:{H:{p0:'Available'}}},'H',[...older,...recent]);
 assert.equal(result.rotation[0].normal,0);
 assert.ok(result.rotation[0].minutes>0);
});
