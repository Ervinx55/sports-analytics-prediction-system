import {singles29} from '../dec29.js';
import {singles27 as picks} from '../dec27.js';
import {singles28} from '../dec28.js';
// Published after kickoff. Store only verified final box scores, never wager results.
const slip = 'kalshi-20261226';
const games = [
 ['football/nfl','CIN','IND','Jonathan Taylor','rushing','YDS'],
 ['football/nfl','WSH','MIN','Justin Jefferson','receiving','REC'],
 ['basketball/nba','NO','BKN','Julius Randle','statistics','PTS'],
 ['basketball/nba','DET','CHI','Daniss Jenkins','statistics','AST','DET'],
 ['basketball/nba','DET','CHI','Josh Giddey','statistics','AST'],
 ['basketball/nba','PHX','DAL'],
 ['basketball/nba','MEM','LAC'],
 ['football/nfl','WSH','MIN','Jayden Daniels','passing','YDS','WSH'],
 ['football/nfl','WSH','MIN','Kirk Cousins','passing','YDS'],
 ['football/nfl','WSH','MIN','T.J. Hockenson','receiving','YDS']
];
const stats={threes:['statistics','3PT'],assists:['statistics','AST'],'rushing yards':['rushing','YDS'],'passing yards':['passing','YDS'],receptions:['receiving','REC'],rebounds:['statistics','REB'],points:['statistics','PTS']};
const feeds=legs=>[...new Map(legs.map(p=>[p.key,p])).values()].map(p=>[p.sport==='NBA'?'basketball/nba':'football/nfl',p.away,p.home,p.player,...(stats[p.market]||[null,null]),p.team]);
export const sunday=feeds(picks), monday=feeds(singles28), tuesday=feeds(singles29);
// Miami hosts both the Dolphins and Heat today. Preserve existing archive keys.
const scoreKey=(league,home,day)=>day===27&&league==='football/nfl'&&home==='MIA'?'NFL:MIA':home;
const root = 'https://site.api.espn.com/apis/site/v2/sports/';
const abbr = team => ({NOP:'NO',LACH:'LAC',NOLA:'NO',NOR:'NO',WAS:'WSH',UTA:'UTAH',NYK:'NY',GSW:'GS',JAC:'JAX',LVR:'LV',KCC:'KC',SAC:'SAC'})[team?.abbreviation]||team?.abbreviation;
const number = x => /^-?\d+$/.test(String(x)) && Number.isSafeInteger(Number(x)) ? Number(x) : null;

export function extract(game, data, day=26) {
 const [league,away,home,name,category,label,playerTeam=home] = game;
 const event = data.header;
 const c = event?.competitions?.[0];
 if (!/^\d+$/.test(event?.id) || !c?.status?.type?.completed ||
     c.status.type.name !== 'STATUS_FINAL' ||
     new Date(c.date).toLocaleDateString('en-US',{timeZone:'America/Chicago'}) !== '12/'+day+'/2026') return {};
 const side = key => c.competitors.find(x=>x.homeAway===key);
 if (abbr(side('away')?.team)!==away || abbr(side('home')?.team)!==home) return {};
 const source = 'https://www.espn.com/'+league.split('/')[1]+'/boxscore/_/gameId/'+event.id;
 const rows = {};
 if (league==='basketball/nba'||!name) {
  const a=number(side('away').score), h=number(side('home').score);
  if (league==='football/nfl' ? a!==null&&h!==null&&a>=0&&h>=0 : a>0&&h>0&&a!==h) rows[scoreKey(league,home,day)]={away:a,home:h,source};
 }
 if (!name) return rows;
 return playerResult(game,data,source,rows);
}
function playerResult(game,data,source,rows={}) {
 const [,,home,name,category,label,playerTeam=home]=game;
 const team=data.boxscore?.players?.find(x=>abbr(x.team)===playerTeam);
 const groups=team?.statistics?.filter(g=>(category==='statistics'||g.name===category)&&g.labels?.includes(label));
 const normalize=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const matches=groups?.flatMap(group=>(group.athletes||[]).filter(a=>{
  const display=normalize(a.athlete?.displayName);
  return display===normalize(name)||(name==='Cam Skattebo'&&display==='cameronskattebo')||(name==='Darius Acuff Jr.'&&display==='dariusacuff');
 }).map(player=>({player,group})));
 if (matches?.length!==1) return rows;
 const {player,group}=matches[0];
 if (player.didNotPlay===true) rows[name]={didNotPlay:true,source};
 else {
  const raw=player.stats?.[group.labels.indexOf(label)];
  // ESPN reports three-point makes and attempts together.
  const pair=label==='3PT' && /^(\d+)-(\d+)$/.exec(String(raw));
  const actual=pair ? (+pair[1]<=+pair[2]?number(pair[1]):null) : number(raw);
  if (actual!==null) rows[name]={actual,source};
 }
 return rows;
}

async function request(url,options={}) {
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(5500)});
 if(!r.ok) throw Error('Data request failed: '+r.status);
 return r.status===204?null:r.json();
}
export async function collect(existing, get=request, day=26) {
 const boards=new Map(), summaries=new Map();
 const tasks=(day===29?tuesday:day===28?monday:day===27?sunday:games).map(async game=>{
  const [league,away,home,name]=game;
  if(day>=27 ? existing[name||scoreKey(league,home,day)] : (!name||existing[name]) && (league==='football/nfl'||existing[home])) return {};
  if (!boards.has(league)) boards.set(league,get(root+league+'/scoreboard?dates=202612'+day+'&limit=100'));
  const board=await boards.get(league);
  const event=board.events.find(e=>{
   const c=e.competitions[0];
   return c.status?.type?.completed && c.competitors.some(x=>x.homeAway==='home'&&abbr(x.team)===home)
    && c.competitors.some(x=>x.homeAway==='away'&&abbr(x.team)===away);
  });
  if (!event || !/^\d+$/.test(event.id)) return {};
  if(!summaries.has(event.id)) summaries.set(event.id,get(root+league+'/summary?event='+event.id));
  const data=await summaries.get(event.id);
  return data.header?.id===event.id ? extract(game,data,day) : {};
 });
 const settled=await Promise.allSettled(tasks);
 return {finals:Object.assign({},...settled.map(r=>r.value)),partial:settled.some(r=>r.status==='rejected')};
}


// Live samples are read-only. Only collect() may supply final grades.
export async function liveScores(get=request,day=27){
 const boards=new Map(), summaries=new Map(), events={};
 let partial=false;
 await Promise.all((day===29?tuesday:day===28?monday:sunday).map(async game=>{
  const [league,away,home,name]=game;
  try{
   if(!boards.has(league))boards.set(league,get(root+league+'/scoreboard?dates=202612'+day+'&limit=100'));
   const board=await Promise.resolve(boards.get(league)).catch(()=>null);
   const side=(c,key)=>c.competitors?.find(x=>x.homeAway===key);
   const matches=c=>c&&abbr(side(c,'away')?.team)===away&&abbr(side(c,'home')?.team)===home;
   const today=date=>new Date(date).toLocaleDateString('en-US',{timeZone:'America/Chicago'})==='12/'+day+'/2026';
   const find=b=>b?.events?.find(x=>matches(x.competitions?.[0])&&today(x.date||x.competitions[0].date));
   let e=find(board);
   if(!e){
    // A dated board can be unavailable at midnight UTC. Never accept a different CT slate.
    const key=league+'-current';
    if(!boards.has(key))boards.set(key,get(root+league+'/scoreboard'));
    e=find(await boards.get(key));
   }
   if(!e||!/^\d+$/.test(e.id)){partial=true;return;}
   const c=e.competitions[0],status=c.status||e.status;
   const state=status.type.state;
   const key=away+' at '+home;
   const row=events[key]??={state,clock:status.type.shortDetail||status.type.detail||status.type.description,
    start:e.date||c.date,players:{}};
   if(state!=='in'&&state!=='post')return;
   const score=k=>number(side(c,k).score);
   row.away=score('away');row.home=score('home');
   if(!name)return;
   if(!summaries.has(e.id))summaries.set(e.id,get(root+league+'/summary?event='+e.id));
   const data=await summaries.get(e.id),h=data.header,contest=h?.competitions?.[0];
   if(h?.id!==e.id||!matches(contest)||!today(contest.date||e.date)){partial=true;return;}
   const stat=playerResult(game,data,null)[name];
   if(Number.isInteger(stat?.actual))row.players[name]=stat.actual;
   else partial=true;
  }catch{partial=true;}
 }));
 return {slip:'kalshi-202612'+day,checked:Date.now(),partial,events};
}

export default async function handler(req,res) {
 if (req.method!=='GET') return res.status(405).end();
 if(req.query?.live==='1'){
  res.setHeader('Cache-Control','public, max-age=0, s-maxage=15, stale-while-revalidate=5');
  return res.status(200).json(await liveScores(request,req.query.day==='29'?29:req.query.day==='28'?28:27));
 }
 const cron=req.headers['user-agent']==='vercel-cron/1.0';
 if(cron && process.env.CRON_SECRET && req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)
  return res.status(401).end();
 if(!cron) res.setHeader('Cache-Control','public, s-maxage=120, stale-while-revalidate=30');
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 const url=(process.env.SUPABASE_URL||'https://yeoxroijaptomomshdii.supabase.co').replace(/\/$/,'')+'/rest/v1/edge_slip_finals_v1';
 const headers={apikey:key,...(key?.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
 async function sync(day,slip){
 const read=async()=>Object.fromEntries((await request(url+'?select=leg_id,result&slip_id=eq.'+slip,{headers})).map(x=>[x.leg_id,x.result]));

  let results=await read(), partial=false;
  if (day>=27 ? (day===29?singles29:day===28?singles28:picks).some(p=>!results[p.key]) : games.some(([league,,home,name])=>(name&&!results[name])||(league==='basketball/nba'&&!results[home]))) {
   const update=await collect(results,request,day);
   partial=update.partial;
   const rows=Object.entries(update.finals).filter(([k])=>!results[k]).map(([leg_id,result])=>({slip_id:slip,leg_id,result}));
   if(rows.length){
    await request(url+'?on_conflict=slip_id,leg_id',{method:'POST',headers:{...headers,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(rows)});
    results=await read();
   }
  }
  return {slip,results,partial};
 }
 try {
  if(!key)throw Error('Storage unavailable');
  const [previous,dec27,dec28,dec29]=await Promise.allSettled([sync(26,slip),sync(27,'kalshi-20261227'),sync(28,'kalshi-20261228'),sync(29,'kalshi-20261229')]);
  if(dec29.status==='rejected'&&previous.status==='rejected'&&dec27.status==='rejected'&&dec28.status==='rejected')throw Error('All archives unavailable');
  if(dec29.status==='rejected'||previous.status==='rejected'||dec27.status==='rejected'||dec28.status==='rejected')console.error('Partial slip archive response');
  return res.status(200).json({...previous.value,dec27:dec27.value,dec28:dec28.value,dec29:dec29.value,partial:previous.value?.partial??true});
 } catch(error) {
  console.error('Slip archive unavailable',error.message);
  return res.status(503).json({error:'Final results unavailable'});
 }
}
