import test, {afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {CBS_NFL_INJURIES_URL,parseCbsNflInjuries,loadCbsNflInjuries,cbsNflSourceHealth,reconcileCbsNflInjuries} from '../../sharp-service/lib/cbs-nfl-injuries.js';

const now=Date.parse('2026-11-29T15:00:00Z'),fetchedAt=new Date(now).toISOString();
const originalFetch=globalThis.fetch,originalCache=globalThis.__edgeLabCbsNflInjuryCache;
afterEach(()=>{globalThis.fetch=originalFetch;globalThis.__edgeLabCbsNflInjuryCache=originalCache;});
const game={game_id:'2026_12_NO_CIN',season:'2026',game_type:'REG',week:'12',gameday:'2026-11-29',home_team:'CIN',away_team:'NO'};
const primary={season:2026,seasonType:'REG',week:12,team:'CIN',playerId:'00-0036410',playerName:'Tee Higgins',position:'WR',reportStatus:'Questionable',practiceStatus:'Did Not Participate In Practice'};
function row({id='2866380',name='Tee Higgins',position='WR',date='Fri, Nov 27',injury='Hamstring',status='Did Not Practice on Friday. Questionable for Week 12 vs. New Orleans'}={}){
 return '<tr class="TableBase-bodyTr"><td><span class="CellPlayerName--short"><span><a href="/nfl/players/'+id+'/player/">T. Higgins</a></span></span><span class="CellPlayerName--long"><span><a href="/nfl/players/'+id+'/player/">'+name+'</a></span></span></td><td>'+position+'</td><td><span class="CellGameDate">'+date+'</span></td><td>'+injury+'</td><td>'+status+'</td></tr>';
}
function page(rows=[row()],{season=2026,team='CIN',headers=['Player','Position','Updated','Injury','Injury Status']}={}){
 return '<!doctype html><html><head><title>NFL Injury Report and Status '+season+'-'+String(season+1).slice(-2)+' - CBS Sports</title></head><body><h1>NFL Injuries</h1><h4 class="TableBase-title"><a href="/nfl/teams/'+team+'/team/">Team</a></h4><div class="TableBase-overflow"><table class="TableBase-table"><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div></body></html>';
}
const parsed=(html=page())=>parseCbsNflInjuries(html,{season:2026,fetchedAt});
const compare=(data=parsed(),patch={})=>reconcileCbsNflInjuries({data,reports:[primary],bindingReports:[primary],game,startsAt:'2026-11-29T18:00:00Z',asOf:fetchedAt,...patch});
const completePage=()=>{
 const teams='ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAC KC LV LAC LAR MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS'.split(' ');
 const sections=teams.map((team,i)=>page([row({id:String(2000000+i),status:'IR. Injured Reserve'})],{team}).match(/<h4[\s\S]*<\/table>/)[0]);
 return page().replace(/<h4[\s\S]*<\/table>/,sections.join(''));
};

test('CBS table parsing preserves the full name, CBS id, date-only update and explicit game reference',()=>{
 const data=parsed();assert.equal(data.status,'AVAILABLE');assert.equal(data.rows.length,1);
 const actual=data.rows[0];assert.equal(actual.playerName,'Tee Higgins');assert.equal(actual.cbsPlayerId,'2866380');
 assert.equal(actual.team,'CIN');assert.equal(actual.sourceUpdatedDate,'2026-11-27');assert.equal(actual.sourceUpdatedDateText,'Fri, Nov 27');assert.equal(actual.datePrecision,'day');assert.equal(actual.dateYearBasis,'PAGE_SEASON');
 assert.equal(actual.sourceUpdatedAt,null);assert.equal(actual.publishedAt,null);assert.equal(actual.cbsStatus,'Questionable');
 assert.equal(actual.week,12);assert.equal(actual.opponent,'NO');assert.equal(actual.venue,'home');
 const health=cbsNflSourceHealth(data);assert.equal('rows' in health,false);assert.equal(health.rowCount,1);assert.equal(health.publicationTimeKnown,false);assert.equal(health.latestSourceUpdatedDate,'2026-11-27');assert.equal(health.dateYearBasis,'PAGE_SEASON');
});

test('body SVG accessibility titles cannot replace or invalidate the document season title',()=>{
 const html=page().replace('<body>','<body><svg><title>Close Menu</title></svg>');assert.equal(parsed(html).status,'AVAILABLE');
});

test('CBS matching compares only a unique current-game identity and explicit week/opponent/venue',()=>{
 const agreement=compare();assert.equal(agreement.comparisons.length,1);assert.equal(agreement.comparisons[0].comparison,'AGREE');assert.equal(agreement.comparisons[0].gameBindingStatus,'EXACT_WEEK_OPPONENT');
 assert.equal(agreement.comparisons[0].playerId,primary.playerId);assert.equal(agreement.comparisons[0].cbsPlayerId,'2866380');
 const difference=compare(parsed(page([row({status:'Out for Week 12 vs. New Orleans. Expected Return - Week 13'})])));
 assert.equal(difference.comparisons[0].comparison,'DIFFERENT');assert.equal(difference.differenceCount,1);assert.equal(primary.reportStatus,'Questionable');
 for(const status of ['Questionable for Week 13 vs. New Orleans','Questionable for Week 12 at New Orleans','Questionable for Week 12 vs. Baltimore','Questionable for Week 12 vs. Unknown Team']){
  const result=compare(parsed(page([row({status})])));assert.equal(result.comparisons.length,0,status);assert.equal(result.excludedReasons.CBS_GAME_REFERENCE_MISMATCH,1);
 }
 for(const status of ['IR. Injured Reserve. Expected Return - Week 12','Inactive for Week 12 vs. New Orleans']){
  const result=compare(parsed(page([row({status})])));assert.equal(result.comparisons[0].comparison,'NOT_COMPARABLE',status);
  if(!status.startsWith('Inactive'))assert.equal(result.comparisons[0].gameBindingStatus,'CONTEXT_ONLY',status);
  assert.equal(result.finalInactivesVerified,false);assert.equal(result.participationConfirmed,false);assert.equal(result.adjustmentApplied,false);assert.equal(result.productionEligible,false);
 }
 const blank=compare(parsed(),{reports:[{...primary,reportStatus:null}],bindingReports:[{...primary,reportStatus:null}]});assert.equal(blank.comparisons[0].comparison,'NOT_COMPARABLE');
});

test('CBS crosswalk preserves suffixes and rejects ambiguous GSIS or CBS identities, wrong team and wrong position',()=>{
 for(const [data,patch] of [
  [parsed(page([row({name:'Tee Higgins Jr.'})])),{}],
  [parsed(),{bindingReports:[primary,{...primary,playerId:'00-0036411'}]}],
  [parsed(page([row(),row({id:'2866381'})])),{}],
  [parsed(page([row()],{team:'BAL'})),{}],
  [parsed(page([row({position:'QB'})])),{}],
  [parsed(),{bindingReports:[{...primary,week:11}]}]
 ])assert.equal(compare(data,patch).comparisons.length,0);
});

test('a model GSIS match cannot corroborate a different requested full name or a missing target name',()=>{
 for(const targetPlayerName of ['Tee Higgins Jr.','Tee Higgins Sr.','T. Higgins',null,'']){
  const result=compare(parsed(),{targetPlayerId:primary.playerId,targetPlayerName});assert.equal(result.comparisons.length,0,targetPlayerName);
 }
 const result=compare(parsed(),{targetPlayerId:primary.playerId,targetPlayerName:'Tee Higgins'});assert.equal(result.comparisons.length,1);assert.equal(result.comparisons[0].dateYearBasis,'PAGE_SEASON');
});

test('malformed supplemental rows fail softly and cannot throw into the primary evidence path',()=>{
 for(const rows of [[null],[{}],[{...parsed().rows[0],cbsPlayerId:'invalid'}]]){
  const result=compare({...parsed(),rows});assert.equal(result.status,'UNAVAILABLE');assert.deepEqual(result.comparisons,[]);
 }
 for(const patch of [{source:'OTHER_SOURCE'},{sourceUrl:'https://example.com/injuries/'}]){const result=compare({...parsed(),...patch});assert.equal(result.status,'UNAVAILABLE');assert.deepEqual(result.comparisons,[]);}
});

test('future, old, post-cutoff and stale CBS evidence is withheld without clearing the primary report',()=>{
 for(const [data,patch] of [
  [parsed(page([row({date:'Mon, Nov 30'})])),{}],
  [parsed(page([row({date:'Fri, Nov 20'})])),{}],
  [parsed(),{asOf:'2026-11-29T14:59:59Z'}],
  [parsed(),{asOf:'2026-11-29T15:31:00Z'}],
  [parsed(),{asOf:'2026-11-29T18:00:00Z'}],
  [parsed(),{game:{...game,game_id:'wrong-game'}}],
  [parsed(),{game:null}]
 ]){const result=compare(data,patch);assert.equal(result.comparisons.length,0);assert.equal(result.participationConfirmed,false);assert.equal(primary.reportStatus,'Questionable');}
});

test('CBS source rejects changed schemas, invalid dates, truncated rows and wrong seasons',()=>{
 for(const html of [
  page([row()],{season:2025}),page([row()],{headers:['Player','Position','Updated','Injury','New Status']}),
  page([row({date:'Fri, Feb 30'})]),page([row({date:'Sat, Nov 27'})]),page([row({id:'not-an-id'})]),
  page([row()]).replace('</td></tr>','</tr>'),page([row()]).replace('</table>',''),page([row()],{team:'ZZZ'}),
  page([row(),row({status:'Out for Week 12 vs. New Orleans'})])
 ]){const data=parsed(html);assert.equal(data.status,'UNAVAILABLE');assert.deepEqual(data.rows,[]);}
 assert.equal(parsed('x'.repeat(2*1024*1024+1)).status,'UNAVAILABLE');
});

test('January CBS dates use the season ending year and expected-return weeks are never game assignments',()=>{
 const data=parseCbsNflInjuries(page([row({date:'Fri, Jan 1',status:'IR. Injured Reserve. Expected Return - Week 18'})]),{season:2026,fetchedAt:'2027-01-02T15:00:00Z'});
 assert.equal(data.status,'AVAILABLE');assert.equal(data.rows[0].sourceUpdatedDate,'2027-01-01');assert.equal(data.rows[0].week,null);assert.equal(data.rows[0].opponent,null);
});

test('CBS loader coalesces reads, caches success briefly and never reuses an expired success after failure',async t=>{
 let at=now,calls=0;t.mock.method(Date,'now',()=>at);globalThis.__edgeLabCbsNflInjuryCache=new Map();
 globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,CBS_NFL_INJURIES_URL);assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);return new Response(completePage(),{headers:{'content-type':'text/html'}});};
 const results=await Promise.all([loadCbsNflInjuries(2026),loadCbsNflInjuries(2026)]);assert.equal(calls,1);assert.ok(results.every(r=>r.status==='AVAILABLE'));
 at+=299999;await loadCbsNflInjuries(2026);assert.equal(calls,1);
 at+=2;globalThis.fetch=async()=>{calls++;return new Response('blocked',{status:403});};
 const failed=await loadCbsNflInjuries(2026);assert.equal(calls,2);assert.equal(failed.status,'UNAVAILABLE');assert.deepEqual(failed.rows,[]);
 await loadCbsNflInjuries(2026);assert.equal(calls,2);at+=60001;await loadCbsNflInjuries(2026);assert.equal(calls,3);
});

test('live CBS acquisition rejects a partial league page rather than presenting it as a complete source',async t=>{
 t.mock.method(Date,'now',()=>now);globalThis.__edgeLabCbsNflInjuryCache=new Map();
 globalThis.fetch=async()=>new Response(page(),{headers:{'content-type':'text/html'}});
 const result=await loadCbsNflInjuries(2026);assert.equal(result.status,'UNAVAILABLE');assert.equal(result.reason,'CBS_TEAM_COVERAGE_INCOMPLETE');assert.deepEqual(result.rows,[]);
});
