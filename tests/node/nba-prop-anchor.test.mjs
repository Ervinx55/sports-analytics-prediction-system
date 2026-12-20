import test from 'node:test';
import assert from 'node:assert/strict';
import {validProp,scoreAnchor,trainAnchor,grade} from '../../sharp-service/lib/nba-prop-anchor.js';
import {replay} from '../../scripts/research/nba-prop-anchor.mjs';

const day=86400000,at=day*30;
const r={game:1,player:1,stat:'points',side:'OVER',line:15.5,odds:-110,opposite:-110,fair:.5,model:.67,
 issued:at,tip:at+day,forecast:at,quote:at,otherQuote:at,settled:at+2*day,actual:17,mins:30,average:28,
 sample:8,availability:'UNKNOWN',defense:117,status:'PASS'};
const data=Array.from({length:300},(_,i)=>({...r,game:i+2,forecast:at-4*day,issued:at-4*day,
 quote:at-4*day,otherQuote:at-4*day,tip:at-3*day,settled:at-2*day,actual:i%5<3?18:10}));
const fit=trainAnchor(data,at);
const zero={...fit,beta:fit.beta.map(()=>0)};

test('same-line bilateral prices, half points and availability checks fail closed',()=>{
 assert.ok(validProp(r));
 for(const patch of [{line:15},{availability:'OUT'},{quote:at-60001},{otherQuote:at+1},{issued:r.tip},
  {model:null},{available:false},{forecast:at-600001},{opposite:0},{fair:.51},{conflict:true}]){
  assert.equal(scoreAnchor({...r,...patch},fit).decision,'BLOCKED');
 }
 assert.equal(scoreAnchor(r,{...fit,cutoff:at+1}).decision,'BLOCKED');
 assert.equal(scoreAnchor(r,{...fit,beta:[]}).decision,'BLOCKED');
});

test('zero fit preserves asymmetric fair price and all outputs remain research only',()=>{
 const fair=.6/(.6+100/220);
 const result=scoreAnchor({...r,odds:-150,opposite:120,fair},zero);
 assert.ok(Math.abs(result.probability-fair)<1e-10);
 assert.equal(result.decision,'AVOID');
 assert.equal(scoreAnchor(r,fit).productionEligible,false);
 assert.deepEqual(scoreAnchor(r,fit),scoreAnchor({...r,actual:0,settled:0},fit));
 const other=scoreAnchor({...r,side:'UNDER',model:1-r.model},fit);
 assert.ok(Math.abs(other.probability+scoreAnchor(r,fit).probability-1)<1e-10);
});

test('training uses only pre-cutoff settlements and rejects undersized histories',()=>{
 assert.equal(fit.n,300);
 assert.throws(()=>trainAnchor(data.slice(0,100),at));
 assert.deepEqual(trainAnchor([...data,r,{...data[0],settled:at},{...data[1],actual:null}],at),fit);
 assert.equal(grade({...r,actual:null}),null);
});

test('sharp and injury adjustments require matched, timely evidence',()=>{
 const b=zero.beta.slice();b[b.length-1]=1;b[b.length-2]=1;
 const score=patch=>scoreAnchor({...r,...patch},{...zero,beta:b}).probability;
 const q={...r,available:true,book:'circa',odds:-140,opposite:115};
 const second={...q,book:'pinnacle'};
 assert.equal(score({sharp:[q,q]}),.5);
 assert.equal(score({sharp:[q,{...second,line:18.5}]}),.5);
 assert.ok(score({sharp:[q,second]})>.5);
 const usage={...r,verified:true,at,overProbabilityDelta:.08};
 assert.equal(score({usage:{...usage,at:at+1}}),.5);
 assert.equal(score({usage:{...usage,player:3}}),.5);
 assert.ok(score({usage})>.5);
});

test('paired replay includes losses, excludes duplicates and reports empty market ROI',()=>{
 for(const rolling of [true,false]){
  const rows=[...data,r,{...r,player:2,actual:10}];
  const v=replay(rows,rolling,at);
  assert.equal(v.eligible,2);
  assert.equal(v.results.model.primary.wins,1);
  assert.equal(v.results.model.primary.units,-.090909);
  assert.equal(v.results.fair.primary.roi,null);
  assert.throws(()=>replay([...rows,r],rolling,at),/Duplicate/);
 }
});
