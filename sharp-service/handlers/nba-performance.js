import {createHash,randomBytes} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
const cookie='__Host-edge_performance';
const attributes='; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=';

export default async function performance(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Vary','Cookie');
 const fail=n=>res.status(n).json({error:n===401?'Locked':'Unavailable'});
 const token=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
 const session=/^[a-f0-9]{64}$/.test(token||'')?digest(token):null;
 if(!['GET','POST'].includes(req.method))return fail(405);
 if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')return fail(403);
 if(req.method==='GET'&&!session)return fail(401);
 if(req.method==='POST'&&(req.headers['x-edge-viewer']!=='1'||
   req.headers.origin!=='https://'+req.headers.host))return fail(403);
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.EDGE_LAB_SERVICE_ROLE_KEY;
 if(!key)return fail(503);
 const headers={'Content-Type':'application/json',apikey:key};
 if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
 const rpc=async(name,body)=>{
  const origin=(process.env.SUPABASE_URL||'https://yeoxroijaptomomshdii.supabase.co').replace(/\/$/,'');
  const response=await fetch(origin+'/rest/v1/rpc/'+name,{method:'POST',headers,
   body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Not available');
  return response.json();
 };
 try{
  if(req.method==='GET'){
   const data=await rpc('nba_shadow_dashboard_v1',{proof:session});
   if(data===null)return fail(401);
   if(!Array.isArray(data.rows)||!data.asOf)return fail(503);
   return res.status(200).json(data);
  }
  if(req.body?.action==='logout'){
   res.setHeader('Set-Cookie',cookie+'='+attributes+'0');
   if(session)await rpc('nba_shadow_access_v1',{action:'logout',proof:session});
   return res.status(200).json({ok:true});
  }
  const code=req.body?.code;
  if(typeof code!=='string'||!/^[a-f0-9]{32}$/.test(code))return fail(401);
  const next=randomBytes(32).toString('hex');
  const ok=await rpc('nba_shadow_access_v1',{action:'login',proof:digest(code),next_hash:digest(next)});
  if(ok!==true)return fail(401);
  res.setHeader('Set-Cookie',cookie+'='+next+attributes+'2592000');
  return res.status(200).json({ok:true});
 }catch{return fail(503);}
}
