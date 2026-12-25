import {books,boardPairs} from './pairs.mjs';
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function rpc(name:string,body:unknown){
 const r=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/'+name,{
  method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify(body),signal:AbortSignal.timeout(7000)});
 if(!r.ok)throw Error('storage '+r.status);
 return r.json();
}
Deno.serve(async req=>{
 const token=req.headers.get('x-collect-ticket');
 if(req.method!=='POST'||!token||!/^[a-f0-9-]{36}$/.test(token)||
   await rpc('claim_nba_quotes_v1',{ticket:token})!==true)return new Response('Forbidden',{status:403});
 let status='FETCH_ERROR',summary={rows:[],counts:{}} as {rows:unknown[],counts:unknown};
 try{
  // Reuse the protected board's provider priority, caching, budget and circuit breakers.
  const url=new URL('https://sports-analytics-prediction-system-tau.vercel.app/api/board');
  url.search=new URLSearchParams({leagues:'NBA',limit:'50',books:books.join(',')}).toString();
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(23000)});
  if(!r.ok){status='HTTP_'+r.status;throw Error();}
  status='INVALID_PAGE';
  const page=await r.json();
  summary=boardPairs(page,Date.now());
  status=!summary.rows.length?'EMPTY':summary.rows.every((r:any)=>books.slice(0,3).every(b=>r.books[b]&&r.totals[b]))?'OK':'PARTIAL';
 }catch{ /* Store only bounded reason codes, never provider headers or payloads. */ }
 await rpc('save_nba_quotes_v1',{payload:{status,...summary}});
 return Response.json({status,counts:summary.counts});
});
