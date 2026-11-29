import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createWinnerStore } from '../../sharp-service/handlers/winner-forecasts.js';

test('read-only winner status tolerates a slow healthy RPC without spending a collection-phase budget', async () => {
  const server = http.createServer((req, res) => {
    assert.equal(req.url, '/rest/v1/rpc/winner_research_status');
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      res.end(JSON.stringify({ status: 'RESEARCH_NOT_CLEARED', productionEligible: false }));
    }, 400);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const store = createWinnerStore({
      env: { SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, SUPABASE_SERVICE_ROLE_KEY: 'test-secret' },
      // Scale the real deadlines equally to keep this integration regression quick.
      deadlineSignal: ms => AbortSignal.timeout(ms / 10)
    });
    const result = await store.status();
    assert.equal(result.status, 'RESEARCH_NOT_CLEARED');
    assert.equal(result.productionEligible, false);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('concurrent standalone status reads share one bounded retry after a transient upstream failure',async()=>{
 let calls=0;const budgets=[];
 const store=createWinnerStore({env:{SUPABASE_SERVICE_ROLE_KEY:'test-secret'},deadlineSignal:ms=>{budgets.push(ms);return new AbortController().signal;},fetchImpl:async()=>{
  const attempt=++calls;await new Promise(resolve=>setTimeout(resolve,10));
  return attempt===1?new Response('private upstream payload',{status:503}):Response.json({status:'RESEARCH_NOT_CLEARED',productionEligible:false});
 }});
 const values=await Promise.all([store.status(),store.status(),store.status()]);
 assert.equal(calls,2);assert.deepEqual(budgets,[8000,4000]);
 assert.ok(values.every(value=>value.status==='RESEARCH_NOT_CLEARED'&&value.productionEligible===false));
 await store.status();assert.equal(calls,3,'a completed status is not retained as current after the request');
});

test('winner status retries a transport timeout once and never retries auth failures or writes',async()=>{
 let reads=0;const store=createWinnerStore({env:{SUPABASE_SERVICE_ROLE_KEY:'test-secret'},fetchImpl:async()=>{if(++reads===1)throw Object.assign(new Error('timeout'),{name:'TimeoutError'});return Response.json({status:'RESEARCH_ONLY'});}});
 assert.equal((await store.status()).status,'RESEARCH_ONLY');assert.equal(reads,2);
 for(const [method,status] of [['status',403],['append',503],['pending',503]]){
  let calls=0;const one=createWinnerStore({env:{SUPABASE_SERVICE_ROLE_KEY:'test-secret'},fetchImpl:async()=>{calls++;return new Response('private upstream payload',{status});}});
  await assert.rejects(()=>one[method]({}),error=>error.code==='DATABASE_HTTP_ERROR'&&error.upstreamStatus===status&&!error.message.includes('private'));
  assert.equal(calls,1,method+' must not retry');
 }
});
