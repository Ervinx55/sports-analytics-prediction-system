import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../sharp-service/handlers/nba-performance.js';
import {distinctCalls,selectRows,summarize} from '../../sharp-service/nba-performance-stats.js';

test('separate phases, strategies and dates and exclude pending or void results',()=>{
 const row={id:'a',phase:'early',strategy:'entry',tip:'2026-12-17T12:00Z',settled:'2026-12-17T14:00Z',grade:'WIN',units:.8,clv:1};
 const data={asOf:'2026-12-19T12:00Z',rows:[row,{...row,strategy:'best'},{...row,phase:'pregame'},
  {...row,tip:'2026-12-01T12:00Z'},{...row,id:'b',grade:'LOSS',units:-1,clv:0},
  {...row,id:'c',grade:'PUSH',units:0,clv:null},{...row,id:'d',grade:'VOID',units:0,clv:null},
  {...row,id:'e',grade:'PENDING',units:null,clv:null}]};
 const a=summarize(selectRows(data,'early','entry',7));
 assert.equal(a.settled,3);assert.equal(a.clv,.5);assert.equal(a.pending,1);
 assert.equal(a.running.length,3);assert.equal(a.roi.toFixed(2),'-6.67');
 assert.equal(summarize([]).roi,null);assert.equal(summarize([data.rows.at(-1)]).units,null);
});
test('private session uses hashes server-side, no cross-origin login or public data',async t=>{
 const old=process.env.SUPABASE_SECRET_KEY;
 process.env.SUPABASE_SECRET_KEY='test-only';
 t.after(()=>{if(old===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=old;});
 let calls=0,session;
 t.mock.method(globalThis,'fetch',async (url,args)=>{
  calls++;
  const body=JSON.parse(args.body);
  if(body.action==='login'){
   assert.equal(body.proof.length,64);
   session=body.next_hash;return Response.json(true);
  }
  assert.equal(body.proof,session);
  return Response.json({asOf:'today',rows:[]});
 });
 const req={method:'GET',headers:{host:'test.local',origin:'https://test.local','x-edge-viewer':'1'}};
 const res={setHeader(k,v){this[k]=v;},status(n){this.code=n;return this;},json(v){this.data=v;}};
 await handler(req,res);assert.equal(res.code,401);assert.equal(calls,0);
 req.method='POST';req.body={code:'a'.repeat(32)};req.headers.origin='https://bad.local';
 await handler(req,res);assert.equal(res.code,403);assert.equal(calls,0);
 req.headers.origin='https://test.local';await handler(req,res);
 assert.equal(res.code,200);assert.match(res['Set-Cookie'],/Secure; HttpOnly; SameSite=Strict/);
 req.method='GET';req.headers.cookie=res['Set-Cookie'].split(';')[0];
 await handler(req,res);assert.equal(res.code,200);
 assert.match(res['Cache-Control'],/no-store/);assert.deepEqual(res.data.rows,[]);
});
test('market counts collapse repeats while retaining new lines and decision changes',()=>{
 const first={tip:'2026-12-20T01:00Z',at:'2026-12-19T20:00Z',decision:'WATCH',player:'A',
  market:'points',line:22.5,side:'OVER',price:-105};
 const later={...first,at:'2026-12-19T21:00Z',price:-110};
 const distinct=distinctCalls([later,first,{...later,decision:'AVOID'},{...later,line:23.5}]);
 assert.equal(distinct.length,3);
 assert.equal(distinct[0].price,-105);
});
