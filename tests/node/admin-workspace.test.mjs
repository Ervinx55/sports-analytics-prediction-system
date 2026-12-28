import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import workspace from '../../sharp-service/handlers/admin-workspace.js';
import {pairs} from '../../sharp-service/admin-feed.js';

test('workspace requires admin and same origin, rejects stale revisions and invalid scope',async()=>{
 const password=process.env.EDGE_ADMIN_PASSWORD=randomUUID();
 process.env.SUPABASE_SERVICE_ROLE_KEY='mock';
 const headers={host:'example.test',origin:'https://example.test','content-type':'application/json','x-edge-workspace':'1',
   authorization:'Basic '+btoa('admin:'+password)};
 const req={headers,method:'POST',query:{workspace:'paper'},body:{revision:2,records:[]}};
 const res={setHeader(){},status(code){this.code=code;return this;},json(){return this.code;}};
 const call=(patch,fetcher=()=>assert.fail('unexpected network'))=>workspace({...req,...patch},res,fetcher);
 assert.equal(await call({headers:{}}),401);
 assert.equal(await call({headers:{...headers,origin:'https://other.test'}}),403);
 assert.equal(await call({query:{workspace:'unknown'}}),400);
 assert.equal(await call({body:{revision:2,records:[{}]}}),400);
 assert.equal(await call({},(url,options)=>{
   assert.equal(new URL(url).searchParams.get('revision'),'eq.2');
   assert.equal(options.method,'PATCH');
   assert.equal(JSON.parse(options.body).revision,3);
   return Response.json([]);
 }),409);
 assert.equal(await call({method:'GET'},()=>Response.json([{revision:3,records:[]}])),200);
});
test('live research excludes stale, unmatched, started and pushable lines',()=>{
 const now=Date.now(), stamp=new Date(now-1000).toISOString();
 const price={period:'game',lineType:'MAIN',available:true,updatedAt:stamp,line:3.5,odds:-110};
 const prop={period:'game',lineType:'MAIN',playerName:'Example',statID:'rebounds',
   over:{books:{draftkings:price}},under:{books:{draftkings:{...price}}}};
 const event={startsAt:new Date(now+600000).toISOString(),matchup:{away:{name:'A'},home:{name:'B'}},players:[{prop}]};
 const data={generatedAt:stamp,events:[event]};
 assert.equal(pairs(data,'NBA',now)[0].marketProbability,0.5);
 assert.equal(pairs(data,'NBA',now+300000).length,0);
 prop.under.books.draftkings.line=4.5;
 assert.equal(pairs(data,'NBA',now).length,0);
 price.line=prop.under.books.draftkings.line=4;
 assert.equal(pairs(data,'NBA',now).length,0);
 price.line=prop.under.books.draftkings.line=3.5;
 event.startsAt=stamp;
 assert.equal(pairs(data,'NBA',now).length,0);
});
