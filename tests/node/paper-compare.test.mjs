import assert from 'node:assert/strict';
import test from 'node:test';
import { capture, quoteMetrics, grade, summarize } from '../../sharp-service/paper-compare-math.js';

const t=Date.parse('2026-12-01T00:00Z');
const input={mode:'combo',platform:'Example',event:'NBA/NFL slate',core:'A, B, C',addon:'D',sameGame:'yes',start:t+300000,quoted:t-60000,base:71.942,variant:1063.82/9.9,confirmed:true};
const alt={...input,mode:'alt',core:'Example player rebounds, full game',side:'over',standard:8,easier:7,base:2,variant:1.6};
test('uses actual combined quote ratios, without assuming independent legs',()=>{
 const p=capture(input,t);
 const m=quoteMetrics(p);
 assert.ok(Math.abs(m.requiredConditional-.6694984114)<1e-8);
 assert.ok(Math.abs(m.variantBreakEven-.0093060847)<1e-7);
 assert.equal(p.sameGame,'yes');
});
test('captures incomplete quote coverage without inventing a price',()=>{
 const p=capture({...input,variant:''},t);
 assert.equal(p.variant,null);
 assert.equal(quoteMetrics(p).requiredConditional,null);
 assert.deepEqual(summarize([p]),{observations:1,matched:0,graded:0,rescued:0,delta:null,binary:{pairs:0,baseWins:0,variantWins:0},adjusted:0,baseNet:null,variantNet:null});
});
test('enforces future start, current simultaneous quote check and easier direction',()=>{
 assert.throws(()=>capture({...input,start:t},t),/before/);
 assert.throws(()=>capture({...input,quoted:t-31*60000},t),/30 minutes/);
 assert.throws(()=>capture({...input,quoted:t+1000},t),/30 minutes/);
 assert.throws(()=>capture({...alt,easier:9},t),/easier/);
 assert.throws(()=>capture({...input,base:' ',variant:1},t),/multiple/);
 assert.throws(()=>capture({...input,confirmed:false},t),/confirm/i);
});
test('a one-stat miss can be rescued, measured at documented payouts',()=>{
 const p=capture(alt,t);
 const g=grade(p,{actual:7,source:'Official box score'},t+400000);
 assert.deepEqual([g.baseMargin,g.variantMargin,g.rescued,g.baseReturn,g.variantReturn],[-1,0,true,0,1.6]);
 const u=capture({...alt,side:'under',standard:6,easier:7},t);
 const z=grade(u,{actual:7,source:'Official box score'},t+400000);
 assert.deepEqual([z.baseMargin,z.variantMargin,z.rescued],[-1,0,true]);
});
test('partial and refund amounts are used as entered and unpaired observations stay out of return',()=>{
 const p=capture(input,t);
 const g=grade(p,{baseReturn:1,variantReturn:2.5,source:'Exact terms'},t+400000);
 assert.equal(g.rescued,false);
 assert.equal(summarize([{...p,result:g}]).delta,1.5);
 assert.throws(()=>grade(p,{baseReturn:0,variantReturn:1,source:'Exact terms'},t+400000),/nested/);
 assert.throws(()=>grade(p,{baseReturn:1,variantReturn:0},t+400000),/evidence/);
 assert.throws(()=>grade(p,{baseReturn:0,variantReturn:0,source:'Exact terms'},t),/after/);
 const missing=capture({...alt,base:''},t);
 const ng=grade(missing,{actual:7,source:'Official box score'},t+400000);
 assert.deepEqual(summarize([{...missing,result:ng}]),{observations:1,matched:0,graded:0,rescued:1,delta:null,binary:{pairs:0,baseWins:0,variantWins:0},adjusted:0,baseNet:null,variantNet:null});
});

test('compares independent paper estimates with exact break-even without multiplying leg chances',()=>{
 const p=capture({...input,base:4,variant:6,baseChancePct:30,variantChancePct:18},t);
 const m=quoteMetrics(p);
 assert.equal(m.baseBreakEven,.25);
 assert.ok(Math.abs(m.baseExpectedNet-.2)<1e-10);
 assert.ok(Math.abs(m.variantExpectedNet-.08)<1e-10);
 assert.ok(Math.abs(m.estimatedConditional-.6)<1e-10);
 assert.throws(()=>capture({...input,baseChancePct:20,variantChancePct:21},t),/exceed/i);
 assert.throws(()=>capture({...alt,baseChancePct:30,variantChancePct:29},t),/easier/i);
 assert.throws(()=>capture({...input,baseChancePct:20},t),/both/i);
 assert.equal(quoteMetrics(capture(input,t)).baseExpectedNet,null);
 assert.equal(quoteMetrics(capture({...input,base:'',baseChancePct:30,variantChancePct:18},t)).baseExpectedNet,null);
});

test('reports paired hit counts separately from exact net returns and special settlements',()=>{
 const p=capture(alt,t);
 const regular=grade(p,{actual:8,source:'Final box'},t+400000);
 const rescue=grade(p,{actual:7,source:'Final box'},t+400000);
 const refund=grade(p,{special:true,baseReturn:1,variantReturn:0.5,source:'Settlement'},t+400000);
 const s=summarize([regular,rescue,refund].map(result=>({...p,result})));
 assert.deepEqual(s.binary,{pairs:2,baseWins:1,variantWins:2});
 assert.deepEqual(s.adjusted,1);
 assert.ok(Math.abs(s.baseNet-0)<1e-10);
 assert.ok(Math.abs(s.variantNet-.7)<1e-10);
 assert.ok(Math.abs(s.delta-.7/3)<1e-10);
});
