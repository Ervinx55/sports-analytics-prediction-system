import {code,makeTeamSample} from '../nba-tempo.js';

function teamBox(group,points){
 const data=group.statistics?.[0];
 if(!Array.isArray(data?.labels)||!Array.isArray(data.athletes))return null;
 const labels=data.labels.map(x=>x.toUpperCase());
 const players=[];
 let poss=0;
 for(const item of data.athletes){
  if(item.didNotPlay||!item.stats?.length)continue;
  const get=(...keys)=>item.stats[labels.findIndex(x=>keys.includes(x))];
  const m=String(get('MIN')).match(/^(\d+)(?::([0-5]\d))?$/);
  if(!m)return null;
  const minutes=+m[1]+Number(m[2]||0)/60;
  const attempts=k=>Number(/^(?:\d+)[-\/](\d+)$/.exec(get(k))?.[1]);
  const count=(...keys)=>/^\d+$/.test(get(...keys))?Number(get(...keys)):NaN;
  poss+=attempts('FG')+.44*attempts('FT')-count('OREB','OR')+count('TO','TOV');
  if(minutes)players.push({name:item.athlete?.displayName,portraitId:item.athlete?.id,minutes,points:count('PTS')});
 }
 return {players,points,poss};
}

export function parseBox(raw,g,received){
 if(String(raw?.header?.id)!==g.eventId||!raw.header.competitions?.[0]?.status?.type?.completed)return null;
 const groups=raw.boxscore?.players;
 if(!Array.isArray(groups)||groups.length!==2)return null;
 const home=code(g.home),away=code(g.away);
 const get=(key,points)=>teamBox(groups.find(t=>code(t.team?.abbreviation)===key)||{},points);
 const h=get(home,g.homeScore),a=get(away,g.awayScore);
 if(!h||!a)return null;
 const x=makeTeamSample(h,a),y=makeTeamSample(a,h);
 return x&&y?{id:g.eventId,start:Date.parse(g.startsAt),received,teams:{[home]:x,[away]:y}}:null;
}
const cache=new Map();
export async function loadBoxes(games,rows,request=fetch){
 const selected=new Set(),byTeam=new Set(rows.filter(r=>Number.isFinite(r.projectedTotal)).flatMap(r=>[r.home,r.away]));
 const finals=games.filter(g=>g.completed&&/^\d+$/.test(g.eventId)&&Date.parse(g.startsAt)<Date.now())
  .sort((a,b)=>Date.parse(b.startsAt)-Date.parse(a.startsAt));
 // Give every team a chance at four usable games before fetching fifth games.
 const samples=[...byTeam].map(team=>finals.filter(g=>g.home===team||g.away===team).slice(0,5));
 for(let i=0;i<5;i++)for(const sample of samples)if(sample[i])selected.add(sample[i]);
 const queue=[...selected].slice(0,72),boxes=[],deadline=Date.now()+10500;
 async function worker(){
  while(queue.length&&Date.now()<deadline){
   const g=queue.shift(),key=[g.eventId,g.homeScore,g.awayScore].join('/');
   const cached=cache.get(key);
   if(cached&&Date.now()-cached.received<3600000){boxes.push(cached);continue;}
   try{
    const response=await request('https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event='+g.eventId,
     {signal:AbortSignal.timeout(3500)});
    if(!response.ok)continue;
    const raw=await response.json(),box=parseBox(raw,g,Date.now());
    if(box){
     if(cache.size>=180)cache.delete(cache.keys().next().value);
     cache.set(key,box);boxes.push(box);
    }
   }catch{/* Keep the independent score forecast when a box is missing. */}
  }
 }
 await Promise.all(Array.from({length:6},worker));
 return boxes;
}
