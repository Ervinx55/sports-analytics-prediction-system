import {platformType} from '../book-catalog.js';
import {pair,fields,settle,report} from './nba-pair-model.js';
import {manualHistory} from './nba-manual-history.js';
import {publicRosterService} from './public-rosters.js';
import {authorized} from './admin-access.js';

const root='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/';
const day=t=>new Date(t).toLocaleDateString('en-CA',{timeZone:'America/Chicago'}).replaceAll('-','');
async function json(url,options={}){
 const r=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(6000)});
 if(!r.ok)throw Error('Research request '+r.status);
 return r.status===204||options.headers?.Prefer?.endsWith('return=minimal')?null:r.json();
}
async function db(query='',method='GET',body,table='nba_shadow_pairs_v1'){
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!key)throw Error('Storage offline');
 const url=(process.env.SUPABASE_URL||'https://yeoxroijaptomomshdii.supabase.co').replace(/\/$/,'');
 return json(url+'/rest/v1/'+table+'?'+query,{method,headers:{
  apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{}),
  'Content-Type':'application/json',Prefer:method==='GET'?'return=representation':table==='nba_shadow_ticks_v1'?'resolution=ignore-duplicates,return=representation':method==='POST'?'resolution=ignore-duplicates,return=minimal':'return=minimal'
 },body:body?JSON.stringify(body):undefined});
}
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.'’]/g,'').toLowerCase().trim();
export function offers(prop,now,provider){
 if(prop?.period!=='game'||!Object.hasOwn(fields,prop.statID)||!['MAIN','ALTERNATE'].includes(prop.lineType))return [];
 const out=[];
 for(const [book,o] of Object.entries(prop.over?.books||{}).sort(([a],[b])=>a.localeCompare(b))){
  const u=prop.under?.books?.[book];
  if(![o,u].every(q=>q?.available===true&&(q.platformType==='sportsbook'||(provider==='SharpAPI'&&q.platformType===undefined&&platformType(book)==='sportsbook'))&&!q.quoteConflict&&
   q.period==='game'&&q.lineType===prop.lineType&&Number.isFinite(q.line)&&
   Date.parse(q.updatedAt)<=now&&now-Date.parse(q.updatedAt)<300000)||o.line!==u.line)continue;
  out.push({book,market:fields[prop.statID],type:prop.lineType,line:o.line,over:o.odds,under:u.odds,overAt:o.updatedAt,underAt:u.updatedAt});
 }
 return out;
}
let next=0;
export async function capture(body){
 const start=Date.now();
 if(start<next||!body?.events?.length)return;
 
 const boards=new Map(),jobs=new Map();
 for(const event of body.events.slice(0,16)){
  const tip=Date.parse(event.startsAt);
  if(!(tip>start+60000&&tip<=start+86400000))continue;
  const quotes=(event.players||[]).map(({prop,propReadiness})=>({prop,readiness:propReadiness,prices:offers(prop,start,event.provider||body.source)})).filter(x=>x.prices.length);
  if(!quotes.length)continue;
  const clubs=await Promise.all(['away','home'].map(k=>publicRosterService.get('NBA',event.matchup[k].name)));
  if(clubs.some(c=>c.status!=='AVAILABLE'||Date.parse(c.expiresAt)<=start))continue;
  const [away,home]=clubs.map(c=>c.espnTeamId);
  const date=day(tip);
  if(!boards.has(date))boards.set(date,await json(root+'scoreboard?dates='+date+'&limit=100'));
  const events=boards.get(date).events.filter(e=>{
   const c=e.competitions?.[0];
   return c?.status?.type?.state==='pre'&&Math.abs(Date.parse(e.date)-tip)<=900000&&
    c.competitors.some(t=>t.homeAway==='home'&&t.team.id===home)&&c.competitors.some(t=>t.homeAway==='away'&&t.team.id===away);
  });
  if(events.length!==1||!/^\d+$/.test(events[0].id))continue;
  const {id:game,date:espnTip}=events[0];
  for(const {prop,prices,readiness} of quotes){
   const name=normalize(prop.playerName);
   if(!name.includes(' '))continue;
   const found=clubs.flatMap(c=>c.players.filter(p=>[p.name,p.displayName].some(n=>normalize(n)===name)).map(p=>({p,c})));
   if(found.length!==1)continue;
   const {p,c}=found[0],athlete=p.espnPlayerID;
   if(!athlete||prop.espnPlayerID&&String(prop.espnPlayerID)!==athlete||prop.verifiedTeam&&normalize(prop.verifiedTeam)!==normalize(c.teamName))continue;
   const k=game+'-'+athlete;
   if(!jobs.has(k))jobs.set(k,{team:c.teamName,athlete,rows:[]});
   for(const q of prices)jobs.get(k).rows.push({...q,game,espnTip,away,home,athlete,team:c.espnTeamId,start:event.startsAt,source:event.provider||body.source,readiness});
  }
 }
 const queue=[...jobs.values()];
 // Rotate across events instead of starving players beyond the first 48.
 if(queue.length>48)queue.push(...queue.splice(0,Math.floor(start/120000)*47%queue.length));
 if(queue.length)next=start+120000;
 const pairs=new Map();
 async function worker(){
  while(queue.length&&Date.now()-start<18000){
   const job=queue.shift(),log=await manualHistory(job).catch(()=>null);
   if(!log||log.athlete!==job.athlete)continue;
   for(const row of job.rows){
    const now=Date.now(),tip=Math.min(Date.parse(row.start),Date.parse(row.espnTip));
    if(log.teamId!==row.team||now>=tip||now-Math.min(Date.parse(row.overAt),Date.parse(row.underAt))>=300000)continue;
    const id=[row.game,row.athlete,row.market,row.type,row.type==='MAIN'?'first':row.line].join('/');
    if(pairs.has(id))continue;
    const forecast=pair(row,log,now);
    if(forecast)pairs.set(id,{id,forecast,tip:new Date(tip).toISOString()});
   }
  }
 }
 queue.splice(48);
 await Promise.all(Array.from({length:4},worker));
 const saved=[...pairs.values()].filter(x=>Date.parse(x.tip)>Date.now()+5000);
 if(saved.length)await db('on_conflict=id','POST',saved);
 console.info('NBA capture',{events:body.events.length,matched:jobs.size,eligible:saved.length});
 return saved.length;
}
export async function grade(){
 const rows=await db('grade=is.null&tip=lt.'+new Date(Date.now()-90*60000).toISOString()+'&tip=gt.'+new Date(Date.now()-7*86400000).toISOString()+'&order=tip.desc&limit=1000');
 const games=[...new Set(rows.map(r=>r.forecast.game))];
 let count=0;
 const results=await Promise.allSettled(games.map(async game=>{
  const data=await json(root+'summary?event='+game);
  const updates=new Map();
  for(const {id,forecast:f} of rows.filter(r=>r.forecast.game===game)){
   const g=settle(f,data);
   if(g)updates.set(id,g);
  }
  const queue=[...updates];
  async function worker(){
   while(queue.length){
    const [id,g]=queue.shift();
    await db('grade=is.null&id=eq.'+encodeURIComponent(id),'PATCH',{grade:{...g,checked:new Date().toISOString()}});
    count++;
   }
  }
  await Promise.all([worker(),worker()]);
 }));
 return {linesUpdated:count,failedGames:results.filter(r=>r.status==='rejected').length};
}
export async function comparison(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const ok=await authorized(req.headers.authorization,process.env.EDGE_ADMIN_PASSWORD,req.headers.cookie);
 if(!ok)return res.status(401).json({error:'Admin only'});
 try{

  const rows=await db('order=captured.desc,id.asc&limit=1000');
  return res.status(200).json(report(rows.reverse()));
 }catch{return res.status(503).json({error:'Comparison unavailable'});}
}
export async function scheduled(req,res,collect){
 res.setHeader('Cache-Control','no-store');
 if(req.headers['user-agent']!=='vercel-cron/1.0'||(process.env.CRON_SECRET&&req.headers.authorization!=='Bearer '+process.env.CRON_SECRET))return res.status(401).end();
 try{
  const now=new Date();
  const hour=now.getUTCHours();
  if(collect&&![15,19,22,0,2].includes(hour))return res.status(204).end();
  const slot=collect?-Math.floor(now.getTime()/3600000):Math.floor(now.getTime()/1800000);
  const lock=await db('on_conflict=slot','POST',{slot},'nba_shadow_ticks_v1');
  if(!lock?.length)return res.status(204).end();
  if(collect){
   const feed=await collect();
   if(!feed?.body?.events?.length)return res.status(feed?.status===200?204:503).end();
   await capture(feed.body);
   return res.status(200).end();
  }
  const result=await grade();
  return res.status(result.failedGames?503:200).end();
 }catch{return res.status(503).end();}
}
