import {env} from 'node:process';
import {next} from '@vercel/functions';
import {authorized} from './lib/admin-access.js';
export const config={runtime:'nodejs',matcher:['/admin.html','/admin','/chat-handoff.html','/chat-handoff','/edge-vnext','/edge-vnext.html','/paper-compare','/paper-compare.html','/api/edge-vnext']};
export default async function middleware(request){
 const headers={'Cache-Control':'private, no-store','Vary':'Authorization'};
 // Resolve the production credential at request time, outside build-time substitutions.
 const secret=env.EDGE_ADMIN_PASSWORD;
 if(!secret||secret.length<24){
  console.error('ADMIN_CONFIG_INVALID',secret?'too_short':'missing');
  return new Response('Admin access has not been configured.',{status:503,headers});
 }
 if(!await authorized(request.headers.get('authorization'),secret)){
  headers['WWW-Authenticate']='Basic realm="Edge Lab admin", charset="UTF-8"';
  return new Response('Admin sign-in required.',{status:401,headers});
 }
 return next({headers});
}
