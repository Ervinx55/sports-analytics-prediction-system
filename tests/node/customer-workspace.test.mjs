import test from 'node:test';
import assert from 'node:assert/strict';
import {authorized} from '../../sharp-service/lib/admin-access.js';
import {addLeg,readDrafts} from '../../sharp-service/slip-store.js';
import {performanceBySport} from '../../sharp-service/slip-postgame.js';
import {normalizeGameResearch} from '../../sharp-service/research-comparison.js';
import {normalizeTheOddsApiBoard} from '../../sharp-service/lib/the-odds-api-provider.js';

test('admin access fails closed without the separate credential',async()=>{
 const secret=crypto.randomUUID(),header='Basic '+btoa('admin:'+secret);
 assert.equal(await authorized(header),false);
 assert.equal(await authorized('Basic invalid',secret),false);
 assert.equal(await authorized(header,secret),true);
 assert.equal(await authorized(header,crypto.randomUUID()),false);
});

test('paper leg statistics separate reviewed leagues, pending results and superseded comparisons',()=>{
 const a={sport:'NBA',eventId:'one',market:'points',side:'OVER',line:20.5,result:{actual:21}};
 const b={eventId:'two',market:'total',side:'UNDER',line:40,result:{home:21,away:19,source:'https://www.nfl.com/game'}};
 const pending={sport:'NBA',eventId:'three',result:null};
 const stats=performanceBySport([{legs:[a,a,b,pending]},{supersededBy:'replacement',legs:[a]},{conditionalLine:true,legs:[b]}]);
 assert.deepEqual(stats.map(r=>[r.sport,r.WIN,r.PUSH,r.PENDING]),[['NBA',1,0,1],['NFL',0,1,0]]);
});

test('builder refuses duplicate, stale, started and unverified legs',t=>{
 let value=null;
 const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>value,setItem:(_,v)=>value=v}});
 t.after(()=>{if(prior)Object.defineProperty(globalThis,'localStorage',prior);else delete globalThis.localStorage;});
 const row={id:'1',eventID:'one',startsAt:new Date(20000).toISOString(),freshness:'CURRENT',period:'reg'};
 for(const patch of [{period:'unverified'},{available:false},{freshness:'STALE'},{quoteConflict:true}])addLeg({...row,...patch},'A',10000);
 addLeg(row,'A',20000);
 assert.equal(readDrafts().legs.length,0);
 addLeg(row,'A',10000);addLeg(row,'A',10000);
 assert.equal(readDrafts().legs.length,1);
});

test('fallback periods need evidence and exact same-period opposing quotes',()=>{
 const now=Date.now(),stamp=new Date(now).toISOString(),startsAt=new Date(now+600000).toISOString();
 const q=period=>({odds:-110,line:42.5,available:true,updatedAt:stamp,period});
 const rows=(over,under)=>normalizeGameResearch({events:[{league:'NFL',provider:'SharpAPI',eventID:'g',startsAt,matchup:{home:{name:'Home'},away:{name:'Away'}},markets:{total:{over:{books:{draftkings:q(over)}},under:{books:{draftkings:q(under)}}}}}],providerObservations:[{league:'NFL',provider:'SharpAPI',fetchedAt:stamp}]},'NFL',now);
 assert.ok(rows().every(r=>r.period==='unverified'&&r.market===null));
 assert.deepEqual(rows('FULL_GAME','game').map(r=>r.market),[.5,.5]);
 assert.ok(rows('reg','game').every(r=>r.market===null));
 assert.deepEqual(rows('1h','1h'),[]);
 const events=normalizeTheOddsApiBoard([{id:'match',sport_key:'americanfootball_nfl',home_team:'Home',away_team:'Away',commence_time:startsAt,bookmakers:[{key:'draftkings',markets:[{key:'totals',last_update:stamp,outcomes:[{name:'Over',price:-110,point:42.5},{name:'Under',price:-110,point:42.5}]}]}]}],{league:'NFL',now});
 assert.equal(events[0].markets.total.over.books.draftkings.period,'game');
});
