import test from 'node:test';
import assert from 'node:assert/strict';
import {eligible,fitCalibration,scoreProp,outcome} from '../../sharp-service/lib/nba-prop-calibration.js';
import {replay,walkForward} from '../../scripts/research/nba-prop-calibration.mjs';

const day=86400000,at=day*100;
const sample={game:1,stat:'points',side:'OVER',line:15.5,odds:-110,opposite:-110,model:.58,fair:.5,
 mins:30,availability:'Available',issued:at,tip:at+day,forecast:at,quote:at,otherQuote:at,settled:at+day*2,actual:16,status:'PASS'};
const fit={cutoff:at,intercept:0,slope:1};
const history=Array.from({length:300},(_,i)=>({...sample,game:i+2,issued:at-4*day,tip:at-3*day,
 forecast:at-4*day,quote:at-4*day,otherQuote:at-4*day,settled:at-day,actual:i%2?14:18}));

test('blocks stale, inconsistent, unavailable and post-tip records',()=>{
 assert.ok(eligible(sample));
 for(const patch of [{quote:at-600001},{otherQuote:at+1},{forecast:null},{opposite:0},{fair:.6},{available:false},
  {tip:at},{availability:'Out'},{conflict:true},{model:NaN},{line:null}]){
  assert.equal(scoreProp({...sample,...patch},fit).decision,'BLOCKED');
 }
 assert.equal(scoreProp(sample,{...fit,cutoff:at+1}).decision,'BLOCKED');
});
test('weights move towards fair, keep a secondary watch and never authorize betting',()=>{
 const a=scoreProp(sample,fit),b=scoreProp({...sample,availability:'Questionable',uncertainRole:true},fit);
 assert.equal(a.decision,'WATCH');
 assert.equal(a.productionEligible,false);
 assert.ok(b.weighted<a.weighted&&b.weighted>sample.fair);
 assert.equal(b.decision,'SECONDARY_WATCH');
 assert.equal(scoreProp({...sample,model:.52},fit).decision,'AVOID');
 assert.deepEqual(scoreProp({...sample,actual:0},fit),a);
 assert.equal(outcome({...sample,actual:15.5}),null);
 assert.equal(outcome({...sample,side:'UNDER'}),0);
});
test('training ignores future decisions, late labels and pushes',()=>{
 const base=fitCalibration(history,at);
 assert.throws(()=>fitCalibration(history.slice(0,199),at));
 assert.deepEqual(fitCalibration([...history,sample,{...history[0],settled:at},{...history[1],actual:15.5}],at),base);
 assert.equal(base.n,300);
 assert.ok(Math.abs(scoreProp(sample,base).calibrated-.5)<1e-6);
});
test('fixed and daily comparisons use identical prices and grade one unit per qualified side',()=>{
 const rows=[...history,sample,{...sample,game:456,actual:11}];
 for(const run of [replay,walkForward]){
  const result=run(rows,at);
  assert.equal(result.holdout,2);
  assert.equal(result.filters.rawDecision.units,-.09091);
  assert.equal(result.filters.decision.roi,null);
  assert.equal(result.scores.calibrated.brier,.25);
 }
 assert.throws(()=>replay([...history,{...sample,game:2}],at),/Overlapping/);
});
