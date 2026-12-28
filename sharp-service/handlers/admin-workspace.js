import {authorized} from '../lib/admin-access.js';
import {restoreHandoff} from '../chat-handoff-data.js';
import {capture,grade} from '../paper-compare-math.js';
import {parseLines} from '../nba-manual.js';

const limits = {paper:250, chat:100, manual:50};
function validate(scope, rows) {
  if (!Array.isArray(rows) || rows.length>limits[scope] ||
      new Set(rows.map(r=>r.id)).size!==rows.length || JSON.stringify(rows).length>1200000) throw Error();
  if (scope==='chat') return restoreHandoff(JSON.stringify(rows));
  if (scope==='manual') return rows.flatMap(r=>{
    if (Date.parse(r.observed)+300000<=Date.now() || Date.parse(r.start)<=Date.now()) return [];
    const parsed=parseLines([r.player,r.team,r.matchup,r.start,r.market,r.line,r.book,r.over,r.under,r.observed].join('|'));
    if(parsed.length!==1 || parsed[0].id!==r.id) throw Error();
    return parsed;
  });
  return rows.map(r=>{
    if(typeof r.id!=='string'||!r.id||r.id.length>100||!Number.isFinite(r.captured)) throw Error();
    const pair=capture({...r,confirmed:true,baseChancePct:r.estimates?r.estimates.base*100:null,
      variantChancePct:r.estimates?r.estimates.variant*100:null},r.captured);
    if(r.result){
      if(!Number.isFinite(r.result.at)) throw Error();
      pair.result=grade(pair,{...r.result,special:r.result.adjusted},r.result.at);
    }
    return {...pair,id:r.id};
  });
}

export default async function workspace(req,res,request=fetch){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vary','Authorization');
  const fail=(code,error)=>res.status(code).json({error});
  if(!await authorized(req.headers.authorization,process.env.EDGE_ADMIN_PASSWORD)){
    res.setHeader('WWW-Authenticate','Basic realm="Edge Lab admin", charset="UTF-8"');
    return fail(401,'Admin sign-in required');
  }
  const scope=req.query.workspace;
  if(typeof scope!=='string'||!Object.hasOwn(limits,scope))return fail(400,'Unknown workspace');
  const write=req.method==='POST';
  if(!write&&req.method!=='GET')return fail(405,'Use GET or POST');
  const headers={'Content-Type':'application/json'};
  let body;
  const params=new URLSearchParams({scope:'eq.'+scope,select:'revision,records,updated_at'});
  if(write){
    if(req.headers.origin!=='https://'+req.headers.host||req.headers['x-edge-workspace']!=='1'||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return fail(403,'Same-origin JSON required');
    const {revision,records}=req.body||{};
    if(!Number.isSafeInteger(revision)||revision<0)return fail(400,'Invalid revision');
    params.set('revision','eq.'+revision);
    headers.Prefer='return=representation';
    try {body=JSON.stringify({revision:revision+1,records:validate(scope,records),updated_at:new Date().toISOString()});}
    catch{return fail(400,'Invalid workspace records or capacity reached');}
  }
  const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key)return fail(503,'Sync unavailable');
  headers.apikey=key;
  if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
  try {
    const response=await request('https://yeoxroijaptomomshdii.supabase.co/rest/v1/edge_admin_workspaces?'+params,
      {method:write?'PATCH':'GET',headers,body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const [row]=await response.json();
    if(!row)return fail(write?409:503,write?'Workspace changed':'Sync unavailable');
    return res.status(200).json(row);
  }catch{return fail(503,'Sync unavailable');}
}
