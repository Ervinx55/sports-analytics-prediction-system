import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCents,stakeLabel} from '../../sharp-service/play-stake.js';
test('flat units never assume a dollar value and respect zero',()=>{
 assert.equal(stakeLabel(null),'1 unit');
 assert.equal(stakeLabel(parseCents('0')),'$0.00');
 assert.equal(stakeLabel(parseCents('2.05')),'$2.05 · 1 unit');
 assert.equal(parseCents('0.1'),10);
 for(const bad of [null,'','-3','NaN','1e2','0.001','1,000','Infinity'])assert.equal(parseCents(bad),null);
});
