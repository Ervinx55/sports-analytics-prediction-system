import test from 'node:test';
import assert from 'node:assert/strict';
import {readHandoff,mergeHandoff,reviewHandoff,quoteState,SCHEMA} from '../../sharp-service/chat-handoff-data.js';
const now=Date.parse('2026-11-30T23:50:00Z');
const base={sport:'NBA',event:'DEN @ DET',startsAt:'2026-12-01T00:00:00Z',subject:'Nikola Jokić',market:'rebounds',period:'full game',side:'over',line:11.5,book:'DraftKings',odds:-109,observedAt:'2026-11-30T23:48:00Z',note:'Draft research only.'};
const packet=(...candidates)=>JSON.stringify({schema:SCHEMA,candidates});
test('imports exact candidate but ignores attempted BUY and imported review metadata',()=>{
 const [r]=readHandoff(packet({...base,status:'BUY',review:'BUY',modelProbability:1}),now);
 assert.equal(r.review,'NEW');assert.equal(r.odds,-109);assert.equal(r.subject,'Nikola Jokić');
 assert.ok(!Object.hasOwn(r,'modelProbability'));assert.ok(!Object.hasOwn(r,'status'));
});
test('dedupes replay and stale prices; a new price requires a new manual review',()=>{
 const [r]=readHandoff(packet(base),now);
 const watched=reviewHandoff([r],r.id,'WATCH',now);
 assert.equal(mergeHandoff(watched,readHandoff(packet({...base,subject:'NIKOLA JOKIC'}),now)).entries[0].review,'WATCH');
 assert.equal(mergeHandoff(watched,readHandoff(packet({...base,odds:-150,observedAt:'2026-11-30T23:42:00Z'}),now)).entries[0].odds,-109);
 const newer=mergeHandoff(watched,readHandoff(packet({...base,odds:-105,observedAt:'2026-11-30T23:49:00Z'}),now)).entries[0];
 assert.equal(newer.review,'NEW');assert.equal(newer.odds,-105);
 assert.equal(mergeHandoff(watched,readHandoff(packet({...base,odds:-103}),now)).entries[0].review,'CHECK PRICE');
});
test('price provenance, event freshness, and manual review fail closed',()=>{
 for(const patch of [{odds:-99},{observedAt:'2026-12-01T00:01:00Z'},{observedAt:null},{side:'LOCK'},{startsAt:'2026-12-01T00:00:00'},{sourceUrl:'javascript:alert(1)'}])
  assert.throws(()=>readHandoff(packet({...base,...patch}),now));
 const [r]=readHandoff(packet(base),now);
 assert.equal(quoteState(r,now),'Recorded quote · verify at book');
 assert.equal(quoteState(r,Date.parse('2026-11-30T23:59:00Z')),'Recorded quote expired');
 assert.equal(quoteState(r,Date.parse(base.startsAt)),'Past start · not active');
 assert.throws(()=>reviewHandoff([r],r.id,'BUY',now));
 assert.throws(()=>reviewHandoff([r],r.id,'WATCH',Date.parse(base.startsAt)));
});

test('a price conflict cannot turn into a WATCH by relabeling or importing an unpriced note',()=>{
 const [first]=readHandoff(packet(base),now);
 const conflicting=mergeHandoff([first],readHandoff(packet({...base,odds:-110}),now)).entries;
 const passed=reviewHandoff(conflicting,first.id,'PASS',now);
 assert.throws(()=>reviewHandoff(passed,first.id,'WATCH',now));
 assert.equal(quoteState(passed[0],now),'Conflicting quotes · verify at book');
 assert.throws(()=>readHandoff(packet({...base,odds:null}),now));
 const [unpriced]=readHandoff(packet({...base,odds:null,observedAt:null}),now);
 assert.equal(mergeHandoff(passed,[unpriced]).entries[0].odds,-109);
});
