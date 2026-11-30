import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {nbaForecastSnapshot,mountNbaForecast} from '../../sharp-service/nba-forecast-view.js';

const start=Date.parse('2026-11-30T21:50:00Z');
const event={eventId:'401',startsAt:'2026-12-01T00:00:00Z',away:'WSH',home:'CHA',projectedHomeMargin:4.528,modelOrigin:'INDEPENDENT_UNCALIBRATED_NBA_MARGIN_BASELINE',calibrationState:'NOT_VALIDATED'};
const fixture=()=>({generatedAt:new Date(start).toISOString(),status:'RESEARCH_SHADOW',historyComplete:true,productionEligible:false,automaticBuyEnabled:false,scoreboardCoverage:{daysAvailable:21,daysRequested:21,upcomingAvailable:true},rows:[event]});

test('NBA shows only independent pregame margins from complete, recent research snapshots',()=>{
 const data=fixture();
 assert.equal(nbaForecastSnapshot(data,start).rows[0].projectedHomeMargin,4.528);
 assert.equal(nbaForecastSnapshot(data,start+600000).state,'fresh');
 assert.equal(nbaForecastSnapshot(data,start+600001).state,'expired');
 assert.deepEqual(nbaForecastSnapshot(data,start+600001).rows,[]);
 for(const change of [{historyComplete:false},{productionEligible:true},{automaticBuyEnabled:true},
  {scoreboardCoverage:{daysAvailable:20,daysRequested:21,upcomingAvailable:true}},{generatedAt:'2026-11-30T21:51:00Z'}]){
  assert.deepEqual(nbaForecastSnapshot({...data,...change},start).rows,[]);
 }
 const existing={...data,rows:[{...event,startsAt:new Date(start).toISOString()},
  {...event,eventId:'2',modelOrigin:'MARKET'},{...event,eventId:'3',projectedHomeMargin:null},
  {...event,eventId:'4',calibrationState:'VALIDATED'},event,event]};
 assert.equal(nbaForecastSnapshot(existing,start).rows.length,1);
});

test('NBA view links a manual-only independent forecast, explains expiry, and never displays scores',async()=>{
 const html=readFileSync(new URL('../../sharp-service/nba.html',import.meta.url),'utf8');
 assert.match(html,/id="nba-research-forecast"/);
 assert.match(html,/nba-forecast-view\.js/);
 let now=start,tick,calls=0;
 function node(tag){return {tag,children:[],textContent:'',disabled:false,
  append(child){this.children.push(child);},replaceChildren(){this.children=[];},
  addEventListener(event,handler){this[event]=handler;}};}
 const list=node('div'),status=node('p'),button=node('button');
 mountNbaForecast({list,status,button,document:{createElement:node},clock:()=>now,interval:fn=>{tick=fn;},
  request:async path=>{calls++;assert.equal(path,'/api/edge-vnext?mode=nba&live=1');return {ok:true,json:async()=>fixture()};}});
 assert.equal(calls,0);
 await button.click();
 assert.equal(calls,1);
 assert.match(status.textContent,/1 upcoming game/);
 assert.match(JSON.stringify(list.children),/Washington Wizards.*Charlotte Hornets/);
 assert.match(JSON.stringify(list.children),/Charlotte Hornets by 4.5/);
 assert.doesNotMatch(JSON.stringify(list.children),/Win probability|Total score/);
 now+=600001;tick();
 assert.equal(calls,1);
 assert.equal(list.children.length,0);
 assert.match(status.textContent,/Forecast expired/);
});
