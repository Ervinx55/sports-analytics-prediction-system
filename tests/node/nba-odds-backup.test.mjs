import {normalizeResearch} from '../../sharp-service/research-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {nbaResearchResponse} from '../../sharp-service/api/nbaprops.js';
import {createNbaBackup} from '../../sharp-service/lib/nba-odds-backup.js';

const failure = {status:503, body:{reason:'NBA_RESEARCH_QUOTES_UNAVAILABLE',events:[]}};
function fixture(remaining='58', stamp=Date.now(), price=-110, market='player_points') {
  const calls=[];
  const event={id:'abc',sport_key:'basketball_nba',home_team:'Home',away_team:'Away',
    commence_time:new Date(Date.now()+3600000).toISOString()};
  const fetcher=async url=>{
    calls.push(url.pathname);
    const data=url.pathname.endsWith('/events')?[event,{...event,id:'def'}]:
      {...event,bookmakers:[{key:'draftkings',markets:[{key:market,
        last_update:new Date(stamp).toISOString(),outcomes:['Over','Under'].map(name=>
          ({description:'Test Player',name,price,point:20.5}))}]}]};
    return Response.json(data,{headers:{'x-requests-remaining':remaining}});
  };
  const loadBackup=createNbaBackup({fetcher,apiKey:'fake',reserve:50,cap:2});
  const run=(options={})=>nbaResearchResponse({loadQuotes:async()=>failure,
    loadExplanation:async()=>null,loadBackup,...options});
  return {run,calls};
}
test('outage returns cached, research-only prices and respects the reserve',async()=>{
  const {run,calls}=fixture();
  const [a,b]=await Promise.all([run(),run()]);
  assert.equal(a.status,200);
  const rows=normalizeResearch(a.body,'NBA');
  assert.equal(rows.length,2);
  assert.ok(rows.every(r=>r.provider==='The Odds API' && r.status==='QUOTE ONLY' && r.model===null));
  assert.equal(b.body.source,'The Odds API');
  const row=a.body.events[0].players[0];
  assert.equal(row.prop.over.books.draftkings.line,20.5);
  assert.equal(row.propReadiness.identityStatus,'UNVERIFIED');
  assert.equal(a.body.productionEligible,false);
  assert.equal(a.body.bookCoverage.books[0].freshQuoteSides,2);
  assert.equal((await run({requestedBooks:['fanduel']})).status,503);
  assert.equal(calls.length,2);
});
test('no spending on unknown or insufficient quota',async()=>{
  for(const remaining of ['54','57','unknown']){
    const {run,calls}=fixture(remaining);
    assert.equal((await run()).status,503);
    assert.equal(calls.length,1);
  }
});
test('skip wrong scope, invalid input and successful primary',async()=>{
  const {run,calls}=fixture();
  for(const args of [{period:'1h'},{includeAltLines:true},{markets:['blocks']}])
    assert.equal((await run(args)).status,503);
  for(const status of [400,200]){
    const result=await run({loadQuotes:async()=>({status,body:{events:[]}}),loadPlayerEvidence:async()=>null});
    assert.equal(result.status,status);
  }
  assert.equal(calls.length,0);
});
test('reject stale, future and invalid prices',async()=>{
  for(const args of [['58',Date.now()-301000],['58',Date.now()+60000],['58',Date.now(),0]])
    assert.equal((await fixture(...args).run()).status,503);
});

test('backup supplies two-stat combinations within the eight-market reserve',async()=>{
  const {run,calls}=fixture('58',Date.now(),-110,'player_points_assists');
  const result=await run({markets:['points+assists']});
  assert.equal(result.body.events[0].players[0].prop.statID,'points+assists');
  assert.equal(calls.length,2);
});
