import test from 'node:test';
import assert from 'node:assert/strict';
import {adminSecret,authorized,sessionCookie} from '../../sharp-service/lib/admin-access.js';
const production='production-example-only-not-a-real-secret';
const preview='preview-example-only-not-a-real-secret';
const env={EDGE_ADMIN_PASSWORD:production,EDGE_PREVIEW_ADMIN_PASSWORD:preview};
test('preview uses separate credential and fails closed without it',async()=>{
 const secret=adminSecret({...env,VERCEL_ENV:'preview'});
 assert.equal(secret,preview);
 const basic=s=>'Basic '+btoa('admin:'+s);
 assert.equal(await authorized(basic(preview),secret),true);
 assert.equal(await authorized(basic(production),secret),false);
 assert.equal(await authorized(basic(production),adminSecret({VERCEL_ENV:'preview',EDGE_ADMIN_PASSWORD:production})),false);
 const cookie=(await sessionCookie(production)).split(';')[0];
 assert.equal(await authorized(null,secret,cookie),false);
});
test('production and local development retain original credential behavior',()=>{
 for(const VERCEL_ENV of ['production','development',undefined])assert.equal(adminSecret({...env,VERCEL_ENV}),production);
});
