import test from 'node:test';
import assert from 'node:assert/strict';
import * as research from '../../sharp-service/lib/nba-research-props.js';
import {normalizeResearch} from '../../sharp-service/research-data.js';
import {normalizeGameResearch} from '../../sharp-service/research-comparison.js';
import {createResearchLoader} from '../../sharp-service/research-loader.js';
import {scopedResearchGameMarkets} from '../../sharp-service/lib/research-game-markets.js';
import {summarizeEvent,researchBoardOddIds} from '../../sharp-service/api/board.js';

const now=Date.parse('2026-11-29T16:00:00Z'),stamp=new Date(now-30000).toISOString(),startsAt=new Date(now+3600000).toISOString();
const playerID='PLAYER_ONE_1_NBA';
const price=(line=2.5,patch={})=>({overUnder:String(line),odds:'-110',available:true,lastUpdatedAt:stamp,...patch});
function event({period='1h',stat='threePointersMade',alts=true}={}){
 const odds={};
 for(const side of ['over','under']){
  const oddID=`${stat}-${playerID}-${period}-ou-${side}`;
  odds[oddID]={oddID,playerID,statEntityID:playerID,statID:stat,periodID:period,sideID:side,betTypeID:'ou',byBookmaker:{draftkings:price(2.5,{...(alts?{altLines:[price(1.5),price(3.5)]}:{})})}};
 }
 return {eventID:'scope-game',leagueID:'NBA',type:'match',status:{startsAt},teams:{home:{teamID:'HOME_NBA',names:{long:'Home'}},away:{teamID:'AWAY_NBA',names:{long:'Away'}}},players:{[playerID]:{playerID,name:'Player One',teamID:'HOME_NBA',position:'SG'}},odds};
}
const page=data=>({payload:{success:true,data,nextCursor:null},fetchedAt:now});
const collect=options=>research.researchPropsResponse({now,key:'test',optimize:async()=>({blocked:false,effectiveLimit:16}),...options});

test('expanded NBA markets use documented native stat IDs in one bounded request',async()=>{
 let requested;
 const r=await collect({fetchPage:async request=>{requested=new URL(request.url);return page([]);}});
 assert.equal(r.status,200);
 for(const stat of ['threePointersMade','points+rebounds','points+assists','rebounds+assists','points+rebounds+assists'])assert.ok(requested.searchParams.get('oddIDs').includes(`${stat}-PLAYER_ID-game-ou-over`),stat);
 assert.equal(requested.searchParams.get('includeAltLines'),'false');
 assert.equal(requested.searchParams.get('limit'),'16');
});

test('first-half main and alternate props remain distinct exact quotes with their own timestamps',async()=>{
 let request;
 const r=await collect({period:'1h',includeAltLines:true,markets:['threePointersMade'],fetchPage:async q=>{request=q;return page([event()]);}});
 const params=new URL(request.url).searchParams;
 assert.equal(params.get('includeAltLines'),'true');
 assert.equal(params.get('oddIDs'),'threePointersMade-PLAYER_ID-1h-ou-over,threePointersMade-PLAYER_ID-1h-ou-under');
 const rows=normalizeResearch(r.body,'NBA',now);
 assert.equal(rows.length,6);assert.equal(new Set(rows.map(row=>row.id)).size,6);
 assert.ok(rows.every(row=>row.period==='1h'&&row.model===null&&row.market===.5));
 assert.equal(rows.filter(row=>row.lineType==='ALTERNATE').length,4);
 assert.equal(r.body.coverage.period,'1h');assert.equal(r.body.coverage.includeAltLines,true);
});

test('alternate availability and freshness are never borrowed from the main quote',async()=>{
 const e=event(),over=e.odds[`threePointersMade-${playerID}-1h-ou-over`].byBookmaker.draftkings;
 delete over.altLines[0].lastUpdatedAt;
 over.altLines[1].available=false;
 const r=await collect({period:'1h',includeAltLines:true,markets:['threePointersMade'],fetchPage:async()=>page([e])});
 const rows=normalizeResearch(r.body,'NBA',now);
 const missingTime=rows.find(row=>row.side==='OVER'&&row.line===1.5);
 assert.ok(missingTime);assert.equal(missingTime.updatedAt,null);assert.equal(missingTime.market,null);
 assert.ok(!rows.some(row=>row.side==='OVER'&&row.line===3.5&&row.available));
 assert.equal(rows.find(row=>row.side==='UNDER'&&row.line===3.5).market,null);
});

test('unexpected periods, unsupported stats and invalid scope fail before provider requests',async()=>{
 let calls=0;const fetchPage=async()=>{calls++;return page([]);};
 for(const options of [{period:'h1'},{period:'2q'},{period:['1h','game']},{includeAltLines:'yes'},{markets:['made_up']},{markets:['points','points']},{markets:[]}]){
  const r=await collect({...options,fetchPage});assert.equal(r.status,400,JSON.stringify(options));
 }
 assert.equal(calls,0);
 assert.equal(typeof research.researchScopeQuery,'function');
 assert.deepEqual(research.researchScopeQuery({period:'1h',includeAltLines:'true',markets:'points+rebounds+assists'},'NBA'),{period:'1h',includeAltLines:true,markets:['points+rebounds+assists']});
});

test('provider records outside requested market/period scope cannot enter the response',async()=>{
 const e=event();Object.assign(e.odds,event({period:'game'}).odds,event({stat:'points'}).odds);
 const r=await collect({period:'1h',markets:['threePointersMade'],fetchPage:async()=>page([e])});
 const rows=normalizeResearch(r.body,'NBA',now);
 assert.equal(rows.length,2);assert.ok(rows.every(row=>row.period==='1h'&&row.marketType==='threePointersMade'&&row.lineType==='MAIN'));
});

test('main and alternate observations at the same threshold do not silently overwrite each other',async()=>{
 const e=event();for(const o of Object.values(e.odds))o.byBookmaker.draftkings.altLines=[price(2.5,{odds:'-120'})];
 const r=await collect({period:'1h',includeAltLines:true,markets:['threePointersMade'],fetchPage:async()=>page([e])});
 const rows=normalizeResearch(r.body,'NBA',now);
 assert.equal(rows.length,4);assert.equal(new Set(rows.map(row=>row.id)).size,4);
 assert.equal(rows.filter(row=>row.lineType==='MAIN'&&row.odds===-110).length,2);
 assert.equal(rows.filter(row=>row.lineType==='ALTERNATE'&&row.odds===-120).length,2);
});

test('a duplicate alternate withdrawal cannot revive an earlier available offer',async()=>{
 for(const reversed of [false,true]){
  const e=event();const over=e.odds[`threePointersMade-${playerID}-1h-ou-over`].byBookmaker.draftkings;
  over.altLines=[price(1.5),price(1.5,{available:false,lastUpdatedAt:new Date(now-5000).toISOString()})];if(reversed)over.altLines.reverse();
  const r=await collect({period:'1h',includeAltLines:true,markets:['threePointersMade'],fetchPage:async()=>page([e])});
  const rows=normalizeResearch(r.body,'NBA',now).filter(row=>row.line===1.5);
  assert.ok(rows.every(row=>row.market===null));
  const withdrawn=rows.find(row=>row.side==='OVER');assert.ok(withdrawn&&withdrawn.available===false);
 }
});

test('research loader requests selected scope and never attaches full-game NFL estimates to first half',async()=>{
 const urls=[];
 const loader=createResearchLoader({now:()=>now,fetchImpl:async url=>{urls.push(url);return {ok:true,json:async()=>({events:[],candidates:[],generatedAt:stamp})};}});
 await loader.load('NFL','props',{period:'1h',includeAltLines:true,markets:['receiving_yards']});
 assert.equal(urls.length,1);const url=new URL(urls[0],'https://test');
 assert.equal(url.searchParams.get('period'),'1h');assert.equal(url.searchParams.get('includeAltLines'),'true');
 assert.equal(loader.state.scope.period,'1h');
});

test('first-half game prices require exact-period pairs and moneyline draw semantics stay unverified',()=>{
 const q={odds:-110,line:55.5,available:true,updatedAt:stamp};
 const board={source:'SportsGameOdds',providerObservations:[{league:'NBA',provider:'SportsGameOdds',fetchedAt:stamp}],events:[{eventID:'g',league:'NBA',sport:'BASKETBALL',startsAt,status:{},matchup:{home:{id:'H',name:'Home'},away:{id:'A',name:'Away'}},markets:{total:Object.fromEntries(['over','under'].map(side=>[side,{oddID:`points-all-1h-ou-${side}`,books:{draftkings:q}}])),moneyline:Object.fromEntries(['home','away'].map(side=>[side,{oddID:`points-${side}-1h-ml-${side}`,books:{draftkings:{...q,line:null}}}]))}}]};
 const rows=normalizeGameResearch(board,'NBA',now);
 assert.equal(rows.length,4);
 assert.ok(rows.filter(row=>row.marketType==='total').every(row=>row.period==='1h'&&row.market===.5));
 assert.ok(rows.filter(row=>row.marketType==='moneyline').every(row=>row.market===null&&/tie|draw/i.test(row.priceCheck.reasons.join(' '))));
});

test('game alternate spreads pair only at exact negatives with independent main and alternate observations',()=>{
 const odds={};
 for(const [side,line] of [['home',-3.5],['away',3.5]]){
  const oddID=`points-${side}-1h-sp-${side}`;
  odds[oddID]={oddID,byBookmaker:{draftkings:{odds:'-110',spread:String(line),available:true,lastUpdatedAt:stamp,altLines:[{odds:'-120',spread:String(line<0?-1.5:1.5),available:true,lastUpdatedAt:stamp}]}}};
 }
 const scoped=scopedResearchGameMarkets({odds},{period:'1h',includeAltLines:true,markets:['spread']});
 const board={source:'SportsGameOdds',providerObservations:[{league:'NBA',provider:'SportsGameOdds',fetchedAt:stamp}],events:[{eventID:'g',league:'NBA',sport:'BASKETBALL',startsAt,status:{},matchup:{home:{id:'H',name:'Home'},away:{id:'A',name:'Away'}},markets:scoped.markets}]};
 const rows=normalizeGameResearch(board,'NBA',now);
 assert.equal(rows.length,4);assert.equal(new Set(rows.map(row=>row.id)).size,4);
 assert.ok(rows.every(row=>row.market===.5));assert.equal(rows.filter(row=>row.lineType==='ALTERNATE').length,2);
 board.events[0].markets.spread.away.books.draftkings.altLines[0].line=2.5;
 assert.ok(normalizeGameResearch(board,'NBA',now).filter(row=>row.lineType==='ALTERNATE').every(row=>row.market===null));
});

test('canonical book aliases at different main lines cannot establish comparable quotes',()=>{
 const q=line=>({odds:-110,line,available:true,updatedAt:stamp,altLines:[{odds:-120,line:60.5,available:true,updatedAt:stamp}]});
 const board={source:'SportsGameOdds',providerObservations:[{league:'NBA',provider:'SportsGameOdds',fetchedAt:stamp}],events:[{eventID:'g',league:'NBA',startsAt,status:{},matchup:{home:{id:'H',name:'Home'},away:{id:'A',name:'Away'}},markets:{total:Object.fromEntries(['over','under'].map(side=>[side,{oddID:`points-all-1h-ou-${side}`,books:{draftkings:q(55.5),DraftKings:q(56.5)}}]))}}]};
 const rows=normalizeGameResearch(board,'NBA',now);
 assert.equal(rows.length,6);assert.ok(rows.every(row=>row.available===false&&row.quoteConflict&&row.market===null));
});

test('board scope requests real first-half IDs and keeps unrequested full-game prices out',()=>{
 const scope={period:'1h',includeAltLines:true,markets:['spread','total']};
 const ids=researchBoardOddIds(scope);assert.equal(ids.length,4);assert.ok(ids.every(id=>id.includes('-1h-')));
 const e=event();e.odds={};
 for(const id of [...ids,'points-home-game-sp-home'])e.odds[id]={oddID:id,byBookmaker:{draftkings:{odds:'-110',spread:'-3.5',overUnder:'55.5',available:true,lastUpdatedAt:stamp}}};
 const result=summarizeEvent(e,scope);
 assert.equal(result.markets.spread.home.oddID,'points-home-1h-sp-home');
 assert.equal(result.markets.moneyline,undefined);
 assert.equal(result.markets.total.over.books.draftkings.line,55.5);
 assert.ok(researchBoardOddIds().some(id=>id.includes('-game-')));
});

test('a documented-scope alternate slate stays within the response budget without splitting quote pairs',async()=>{
 const e=event({period:'game'});e.odds={};e.players={};
 for(let n=0;n<20;n++){
  const id=`PLAYER_${n}_1_NBA`;e.players[id]={playerID:id,name:'Player '+n,teamID:'HOME_NBA',position:'SG'};
  for(const stat of ['points','rebounds','assists','threePointersMade','points+rebounds','points+assists','rebounds+assists','points+rebounds+assists'])for(const side of ['over','under']){
   const oddID=`${stat}-${id}-game-ou-${side}`;
   e.odds[oddID]={oddID,playerID:id,statEntityID:id,statID:stat,periodID:'game',sideID:side,betTypeID:'ou',byBookmaker:{draftkings:price(2.5,{altLines:Array.from({length:40},(_,i)=>price(i+.5))})}};
  }
 }
 const r=await collect({includeAltLines:true,fetchPage:async()=>page([e])});
 assert.ok(Buffer.byteLength(JSON.stringify(r.body))<=3_200_000);
 assert.ok(r.body.coverage.responseTruncatedMarketRecords>0);
 assert.ok(r.body.events[0].players.every(p=>p.prop.over?.books.draftkings&&p.prop.under?.books.draftkings));
 assert.ok(r.body.events[0].players.filter(p=>p.prop.lineType==='MAIN').length===160,'Main lines are retained before alternatives');
});
