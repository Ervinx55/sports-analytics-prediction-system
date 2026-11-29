import test from 'node:test';
import assert from 'node:assert/strict';
import {boundResearchResponse} from '../../sharp-service/lib/research-response-budget.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';
const now=Date.parse('2026-11-29T16:00:00Z'),stamp=new Date(now).toISOString();
const quote={line:2.5,odds:-110,available:true,updatedAt:stamp,lineType:'MAIN'};
function player(n){return {prop:{playerID:'P'+n,statID:'points',lineType:'MAIN',over:{books:{draftkings:quote}},under:{books:{draftkings:quote}}},context:{history:'historical context '.repeat(100)},propReadiness:{reasons:['MINUTES_UNVERIFIED'],availability:{status:'QUESTIONABLE',sourceUrl:'https://www.nba.com/report',publishedAt:stamp},lineup:{status:'EXPECTED_STARTER'}}};}
test('final enriched research is capped in bytes with whole pairs, event balance and accurate readiness counts',()=>{
 const body={generatedAt:stamp,coverage:{markets:['points','assists']},events:[0,1,2].map(i=>({eventID:'event'+i,players:Array.from({length:20},(_,j)=>player(i*20+j))})),propReadiness:{contract:'nba-prop-readiness-summary-v1',checkedAt:stamp,evaluatedPlayerMarkets:60},bookCoverage:{requested:['draftkings'],configured:['draftkings']}};
 const before=structuredClone(body),result=boundResearchResponse(body,{maxBytes:18000,now});
 const size=Buffer.byteLength(JSON.stringify(result));assert.ok(size<=18000);assert.equal(result.coverage.responseBytes,size);assert.equal(result.events.length,3);
 const counts=result.events.map(e=>e.players.length);assert.ok(Math.max(...counts)-Math.min(...counts)<=1);
 const rows=result.events.flatMap(e=>e.players);assert.equal(result.propReadiness.evaluatedPlayerMarkets,rows.length);assert.equal(result.propReadiness.availabilityCounts.QUESTIONABLE,rows.length);assert.equal(result.propReadiness.reasonCounts.MINUTES_UNVERIFIED,rows.length);assert.equal(result.propReadiness.checkedAt,stamp);
 assert.ok(rows.every(p=>p.prop.over.books.draftkings&&p.prop.under.books.draftkings&&p.propReadiness.availability.sourceUrl==='https://www.nba.com/report'));
 assert.equal(result.coverage.responseTruncatedMarketRecords,60-rows.length);assert.deepEqual(result.coverage.marketsWithoutQuotes,['assists']);assert.ok(result.coverage.reasons.includes('RESPONSE_SIZE_LIMIT_REACHED'));
 assert.equal(result.bookCoverage.books[0].observedQuoteSides,rows.length*2);assert.deepEqual(body,before);
 const again=boundResearchResponse(result,{maxBytes:10000,now});assert.ok(Buffer.byteLength(JSON.stringify(again))<=10000);assert.equal(again.coverage.responseTruncatedMarketRecords,60-again.events.reduce((n,e)=>n+e.players.length,0),'Second enrichment cap retains the original omitted count');
});
test('board research cap preserves whole outcome groups including each alternate quote',()=>{
 const market=()=>Object.fromEntries(['over','under'].map(side=>[side,{oddID:'points-all-1h-ou-'+side,books:{draftkings:{...quote,altLines:Array.from({length:40},(_,n)=>({...quote,line:n+.5,lineType:'ALTERNATE'}))}}}]));
 const body={fetchedAt:stamp,researchCoverage:{period:'1h',includeAltLines:true,markets:['total']},events:Array.from({length:8},(_,i)=>({eventID:'g'+i,markets:{total:market()}})),eventCount:8};
 const result=boundResearchResponse(body,{maxBytes:40000,now});assert.ok(Buffer.byteLength(JSON.stringify(result))<=40000);assert.ok(result.events.length>0&&result.events.length<8);assert.equal(result.eventCount,result.events.length);
 for(const event of result.events)for(const side of ['over','under'])assert.equal(event.markets.total[side].books.draftkings.altLines.length,40);
 assert.equal(result.researchCoverage.alternateQuoteSides,result.events.length*80);
});
test('unexpected oversized metadata returns a compact explicit unavailable result',()=>{
 const result=boundResearchResponse({coverage:{},events:[],unexpected:'x'.repeat(10000)},{maxBytes:4096,now});
 assert.ok(Buffer.byteLength(JSON.stringify(result))<=4096);assert.equal(result.reason,'RESEARCH_RESPONSE_METADATA_LIMIT');assert.equal(result.productionEligible,false);
});
test('unavailable prop and game observations do not claim available market coverage',()=>{
 const p=player(1);for(const side of ['over','under'])p.prop[side].books.draftkings={...quote,available:false};
 const props=boundResearchResponse({generatedAt:stamp,coverage:{markets:['points']},events:[{players:[p]}]},{now});
 assert.deepEqual(props.coverage.marketsWithoutQuotes,['points']);
 const games=boundResearchResponse({fetchedAt:stamp,researchCoverage:{markets:['total']},events:[{markets:{total:Object.fromEntries(['over','under'].map(side=>[side,{books:{draftkings:{...quote,available:false}}}]))}}]},{now});
 assert.deepEqual(games.researchCoverage.marketsWithoutQuotes,['total']);
});
test('game coverage excludes canonical book aliases at different exact lines',()=>{
 const body={researchCoverage:{markets:['total']},events:[{markets:{total:Object.fromEntries(['over','under'].map(side=>[side,{books:{draftkings:quote,DraftKings:{...quote,line:3.5}}}]))}}]};
 const out=boundResearchResponse(body,{now});assert.deepEqual(out.researchCoverage.marketsWithoutQuotes,['total']);assert.equal(out.bookCoverage.books[0].availableQuoteSides,0);assert.equal(out.bookCoverage.books[0].freshQuoteSides,0);
});
test('metadata-limit failure is an error state instead of a successful empty research slate',async()=>{
 const data=boundResearchResponse({generatedAt:stamp,coverage:{},events:[],unexpected:'x'.repeat(10000)},{maxBytes:4096,now});
 const loader=createResearchLoader({now:()=>now,fetchImpl:async()=>({ok:true,json:async()=>data})});await loader.load('NBA');assert.equal(loader.state.status,'error');
});
