import {next} from '@vercel/functions';
import {adminSecret,authorized} from './lib/admin-access.js';
export const config={runtime:'nodejs',matcher:['/admin.html','/admin','/chat-handoff.html','/chat-handoff','/edge-vnext','/edge-vnext.html','/paper-compare','/paper-compare.html','/api/edge-vnext']};
export default async function middleware(request){
 const headers={'Cache-Control':'private, no-store','Vary':'Authorization, Cookie, Accept'};
 // Resolve the environment-specific credential at request time, outside build-time substitutions.
 const secret=adminSecret();
 if(!secret||secret.length<24){
  console.error('ADMIN_CONFIG_INVALID',secret?'too_short':'missing');
  return new Response('Admin access has not been configured.',{status:503,headers});
 }
 if(!await authorized(request.headers.get('authorization'),secret,request.headers.get('cookie'))){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/')&&request.headers.get('accept')?.includes('text/html')){
   const location='/admin-login.html?next='+encodeURIComponent(url.pathname+url.search);
   return new Response(null,{status:303,headers:{...headers,Location:location}});
  }
  if(!url.pathname.startsWith('/api/'))headers['WWW-Authenticate']='Basic realm="Edge Lab admin", charset="UTF-8"';
  return new Response('Admin sign-in required.',{status:401,headers});
 }
 return next({headers});
}
