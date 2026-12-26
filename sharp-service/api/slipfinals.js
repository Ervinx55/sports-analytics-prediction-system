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
const root = 'https://site.api.espn.com/apis/site/v2/sports/';
const abbr = team => team?.abbreviation === 'WAS' ? 'WSH' : team?.abbreviation;
const number = x => /^-?\d+$/.test(String(x)) && Number.isSafeInteger(Number(x)) ? Number(x) : null;

export function extract(game, data) {
 const [league,away,home,name,category,label,playerTeam=home] = game;
 const event = data.header;
 const c = event?.competitions?.[0];
 if (!/^\d+$/.test(event?.id) || !c?.status?.type?.completed ||
     c.status.type.name !== 'STATUS_FINAL' ||
     new Date(c.date).toLocaleDateString('en-US',{timeZone:'America/Chicago'}) !== '12/26/2026') return {};
 const side = key => c.competitors.find(x=>x.homeAway===key);
 if (abbr(side('away')?.team)!==away || abbr(side('home')?.team)!==home) return {};
 const source = 'https://www.espn.com/'+league.split('/')[1]+'/boxscore/_/gameId/'+event.id;
 const rows = {};
 if (league==='basketball/nba') {
  const a=number(side('away').score), h=number(side('home').score);
  if (a>0 && h>0 && a!==h) rows[home]={away:a,home:h,source};
 }
 if (!name) return rows;
 const team=data.boxscore?.players?.find(x=>abbr(x.team)===playerTeam);
 const group=team?.statistics?.find(g=>(category==='statistics'||g.name===category)&&g.labels?.includes(label));
 const matches=group?.athletes?.filter(a=>a.athlete?.displayName===name);
 if (matches?.length!==1) return rows;
 const player=matches[0];
 if (player.didNotPlay===true) rows[name]={didNotPlay:true,source};
 else {
  const actual=number(player.stats?.[group.labels.indexOf(label)]);
  if (actual!==null) rows[name]={actual,source};
 }
 return rows;
}

async function request(url,options={}) {
 const r=await fetch(url,{...options,signal:AbortSignal.timeout(5500)});
 if(!r.ok) throw Error('Data request failed: '+r.status);
 return r.status===204?null:r.json();
}
export async function collect(existing, get=request) {
 const boards=new Map(), summaries=new Map();
 const tasks=games.map(async game=>{
  const [league,away,home,name]=game;
  if ((!name||existing[name]) && (league==='football/nfl'||existing[home])) return {};
  if (!boards.has(league)) boards.set(league,get(root+league+'/scoreboard?dates=20261226&limit=100'));
  const board=await boards.get(league);
  const event=board.events.find(e=>{
   const c=e.competitions[0];
   return c.status?.type?.completed && c.competitors.some(x=>x.homeAway==='home'&&abbr(x.team)===home)
    && c.competitors.some(x=>x.homeAway==='away'&&abbr(x.team)===away);
  });
  if (!event || !/^\d+$/.test(event.id)) return {};
  if(!summaries.has(event.id)) summaries.set(event.id,get(root+league+'/summary?event='+event.id));
  const data=await summaries.get(event.id);
  return data.header?.id===event.id ? extract(game,data) : {};
 });
 const settled=await Promise.allSettled(tasks);
 return {finals:Object.assign({},...settled.map(r=>r.value)),partial:settled.some(r=>r.status==='rejected')};
}

export default async function handler(req,res) {
 if (req.method!=='GET') return res.status(405).end();
 const cron=req.headers['user-agent']==='vercel-cron/1.0';
 if(cron && process.env.CRON_SECRET && req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)
  return res.status(401).end();
 if(!cron) res.setHeader('Cache-Control','public, s-maxage=120, stale-while-revalidate=30');
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 const url=(process.env.SUPABASE_URL||'https://yeoxroijaptomomshdii.supabase.co').replace(/\/$/,'')+'/rest/v1/edge_slip_finals_v1';
 const headers={apikey:key,...(key?.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
 const read=async()=>Object.fromEntries((await request(url+'?select=leg_id,result&slip_id=eq.'+slip,{headers})).map(x=>[x.leg_id,x.result]));
 try {
  if (!key) throw Error('Storage unavailable');
  let results=await read(), partial=false;
  if (games.some(([league,,home,name])=>(name&&!results[name])||(league==='basketball/nba'&&!results[home]))) {
   const update=await collect(results);
   partial=update.partial;
   const rows=Object.entries(update.finals).filter(([k])=>!results[k]).map(([leg_id,result])=>({slip_id:slip,leg_id,result}));
   if(rows.length){
    await request(url+'?on_conflict=slip_id,leg_id',{method:'POST',headers:{...headers,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(rows)});
    results=await read();
   }
  }
  return res.status(200).json({slip,results,partial});
 } catch(error) {
  console.error('Slip archive unavailable',error.message);
  return res.status(503).json({error:'Final results unavailable'});
 }
}
