import test from 'node:test';
import assert from 'node:assert/strict';
import {authorized} from '../../sharp-service/lib/admin-access.js';
import session from '../../sharp-service/handlers/admin-session.js';
test('admin session requires same-origin credentials, expires, rotates and clears',async t=>{
 const secret=crypto.randomUUID(),original=process.env.EDGE_ADMIN_PASSWORD;
 process.env.EDGE_ADMIN_PASSWORD=secret;
 t.after(()=>{if(original===undefined)delete process.env.EDGE_ADMIN_PASSWORD;else process.env.EDGE_ADMIN_PASSWORD=original;});
 const call=async(body,origin='https://example.test')=>{
  const out={};
  await session({method:'POST',body,headers:{host:'example.test',origin,'x-edge-session':'1','content-type':'application/json'}},
   {setHeader(k,v){out[k]=v},status(n){out.status=n;return this},json(v){out.body=v}});
  return out;
 };
 const input={username:'admin',password:secret};
 assert.equal((await call(input,'https://other.test')).status,403);
 assert.equal((await call({...input,password:'wrong'})).status,401);
 const result=await call(input);
 assert.equal(result.status,200);
 const cookie=result['Set-Cookie'];
 assert.ok(!cookie.includes(secret));
 assert.match(cookie,/Secure; HttpOnly; SameSite=Strict; Max-Age=7200/);
 const check=()=>authorized(null,secret,'foo=1; '+cookie);
 assert.ok(await check());
 assert.equal(await authorized(null,crypto.randomUUID(),cookie),false);
 assert.equal(await authorized(null,secret,cookie.replace('=1','=2')),false);
 const now=Date.now;
 try{Date.now=()=>now()+7300000;assert.equal(await check(),false);}finally{Date.now=now;}
 assert.match((await call({action:'logout'}))['Set-Cookie'],/Max-Age=0/);
});