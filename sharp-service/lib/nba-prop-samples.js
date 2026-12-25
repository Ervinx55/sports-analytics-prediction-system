import {verifiedArchivedPlayers} from './nba-verified-history.js';

// Keep raw box scores on the server. A combination is the sum within one game.
export function propSamples(snapshot,now){
 const index=new Map(),seen=new Set();
 const age=now-Date.parse(snapshot?.generatedAt);
 if(!Number.isFinite(age)||age<0||age>600000||!Array.isArray(snapshot?.history))return ()=>null;
 for(const item of snapshot.history){
  const s=item?.summary,time=Date.parse(s?.startsAt);
  if(!s?.id||!(time<now&&time>=now-60*86400000)||!(Date.parse(s.observedAt)<=now)||seen.has(s.id))continue;
  seen.add(s.id);
  let players;
  try{players=verifiedArchivedPlayers(item,now);}catch{continue;}
  for(const p of players){
   if(!p.id||!p.teamId||!(p.minutes>0)||players.filter(x=>x.id===p.id).length!==1)continue;
   const key=JSON.stringify([p.id,p.teamId]);
   if(!index.has(key))index.set(key,[]);
   const links=(s.backupEvidence?.playerCrosswalk||[]).filter(x=>x.sgoPlayerID===p.id&&x.teamId===p.teamId);
   const raw=links.length===1?item.raw?.[p.archiveSide]?.players?.find(x=>x.player?.id===links[0].bdlPlayerID):null;
   const made=raw?.fg3m;
   const threes=Number.isSafeInteger(made)&&made>=0&&3*made<=p.points&&
    (p.threePointersMade==null||p.threePointersMade===made)?made:null;
   index.get(key).push({time,id:s.id,p:{...p,threePointersMade:threes}});
  }
 }
 return (event,player,includeWorkload=false)=>{
  const b=player.explanationBinding,prop=player.prop;
  if(b?.contract!=='sgo-event-roster-v1'||b.eventID!==event.eventID||b.playerID!==prop?.playerID||
    Date.parse(b.startsAt)!==Date.parse(event.startsAt)||!(Date.parse(event.startsAt)>now)||prop.periodID==='1h')return null;
  const parts=String(prop.statID).split('+');
  if(!parts.every(k=>['points','rebounds','assists','threePointersMade'].includes(k)))return null;
  const a=(index.get(JSON.stringify([b.playerID,b.teamId]))||[]).filter(g=>g.id!==event.eventID)
   .sort((a,b)=>b.time-a.time).slice(0,12);
  if(a.length<6||a.some(({p})=>parts.some(k=>!Number.isSafeInteger(p[k])||p[k]<0)))return null;
  const values=a.map(({p})=>parts.reduce((v,k)=>v+p[k],0));
  return includeWorkload?{values,units:a.map(g=>g.p.minutes)}:values;
 };
}
