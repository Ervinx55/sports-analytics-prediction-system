// Public reporting only. A missing injury entry is never an activation.
const paths={NBA:'basketball/nba',NFL:'football/nfl',MLB:'baseball/mlb',NHL:'hockey/nhl',NCAAF:'football/college-football'};
const cache=new Map();
export function injuryRows(payload,now){
 if(!Array.isArray(payload?.injuries))throw Error('Invalid injury payload');
 const rows=[];
 for(const group of payload.injuries){
  for(const item of group.injuries??[]){
   const athlete=item.athlete,stamp=Date.parse(item.date);
   if(!athlete?.displayName||!group.displayName||!/^\d+$/.test(athlete.id)||
      !(stamp<=now&&now-stamp<48*3600000)||typeof item.status!=='string')continue;
   const note=String(item.shortComment||'').slice(0,500);
   rows.push({team:group.displayName,athlete:String(athlete.id),player:athlete.displayName,
    status:item.status,reportedAt:stamp,note});
  }
 }
 return rows;
}
export async function returnFeed(sport,{now=Date.now(),read=fetch}={}){
 if(!Object.hasOwn(paths,sport))return null;
 const old=cache.get(sport);
 if(read===fetch&&old?.until>now)return old.data;
 const source='https://site.api.espn.com/apis/site/v2/sports/'+paths[sport]+'/injuries?limit=1000';
 let data={sport,asOf:now,source,rows:[],status:'UNAVAILABLE',productionEligible:false};
 try{
  const res=await read(source,{signal:AbortSignal.timeout(5500),redirect:'error'});
  if(!res.ok)throw Error();
  const raw=await res.json();const rows=injuryRows(raw,now);const group=raw.injuries.find(g=>g.injuries?.length);const item=group?.injuries?.[0];data.diagnostics={count:raw.injuries.length,team:group?.displayName,teamFields:Object.keys(group??{}),recordFields:Object.keys(item??{}),playerFields:Object.keys(item?.athlete??{}),date:item?.date,id:item?.athlete?.id};
  data={...data,status:rows.length?'REPORTED':'NO_RECENT_REPORTS',rows};
 }catch{}
 if(read===fetch)cache.set(sport,{until:now+20000,data});
 return data;
}
