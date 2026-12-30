import {authorized,sessionCookie} from '../lib/admin-access.js';
const attempts=new Map();
export default async function session(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const reply=(code,ok=false)=>res.status(code).json({ok});
 const h=req.headers;
 if(req.method!=='POST')return reply(405);
 if(!h.host||h.origin!=='https://'+h.host||h['x-edge-session']!=='1'||
    !/^application\/json(?:;|$)/i.test(h['content-type']||''))return reply(403);
 if(req.body?.action==='logout'){
  res.setHeader('Set-Cookie',await sessionCookie(null));
  return reply(200,true);
 }
 const secret=process.env.EDGE_ADMIN_PASSWORD;
 if(!secret||secret.length<24)return reply(503);
 const ip=String(h['x-vercel-forwarded-for']||req.socket?.remoteAddress||'local').split(',')[0];
 const now=Date.now();
 for(const [k,a] of attempts)if(a.until<=now)attempts.delete(k);
 const a=attempts.get(ip)||{count:0,until:now+60000};
 if(a.count>=8||attempts.size>=5000)return reply(429);
 a.count++;attempts.set(ip,a);
 const {username,password}=req.body||{};
 let basic='';
 if(username==='admin'&&typeof password==='string'&&password.length<=1024){
  try{basic='Basic '+btoa('admin:'+password);}catch{}
 }
 if(!await authorized(basic,secret))return reply(401);
 attempts.delete(ip);
 res.setHeader('Set-Cookie',await sessionCookie(secret));
 return reply(200,true);
}
