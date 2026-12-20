import test from 'node:test';
import assert from 'node:assert/strict';
import {totalAnchor,totalQuotes} from '../../sharp-service/lib/nba-total-anchor.js';
const row={eventId:'a',startsAt:'2026-12-20T01:00:00Z',projectedTotal:240};
const now='2026-12-20T00:54:00Z';
const odds={provider:{id:100},total:{over:{close:{line:'o220.5',odds:'-110'}},under:{close:{line:'u220.5',odds:'-110'}}}};
const e={id:'a',date:row.startsAt,status:{type:{state:'pre'}},competitions:[{odds:[odds]}]};
const quote=totalQuotes({events:[e]},now).get('a');
test('market anchor keeps baseline and never enables buys',()=>{
 const x=totalAnchor(row,quote,now);
 assert.equal(x.projectedTotal,223.425);
 assert.equal(x.productionEligible,false);
 assert.equal(x.baseline,240);
});
test('reject stale, late, live, unmatched and unpaired quotes',()=>{
 for(const change of [{state:'in'},{eventId:'b'},{startsAt:now},{observedAt:'2026-12-20T00:56Z'},
  {observedAt:'2026-12-20T00:40Z'},{over:{line:'o221.5',odds:-110}},{under:null},{book:'fanduel'}])
  assert.equal(totalAnchor(row,{...quote,...change},now),null);
 assert.equal(totalAnchor(row,quote,row.startsAt),null);
 assert.equal(totalQuotes({events:[e,e]},now).get('a'),null);
});
