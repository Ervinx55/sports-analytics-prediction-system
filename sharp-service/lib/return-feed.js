// Public reporting only. A missing injury entry is never an activation.
const paths={NBA:'basketball/nba',NFL:'football/nfl',MLB:'baseball/mlb',NHL:'hockey/nhl',NCAAF:'football/college-football'};
const cache=new Map();
export function injuryRows(payload,now){
 if(!Array.isArray(payload?.injuries))throw Error('Invalid injury payload');
 const rows=[];
 for(const group of payload.injuries){
  for(const item of group.injuries??[]){
   const athlete=item.athlete,stamp=Date.parse(item.date);
   const ids=new Set((athlete?.links??[]).map(l=>/^https?:\/\/(?:www\.)?espn\.com\/[^?#]+?\/_\/id\/(\d+)(?:\/|$)/.exec(l.href)?.[1]).filter(Boolean));
   if(athlete?.id)ids.add(String(athlete.id));
   if(!athlete?.displayName||!group.displayName||ids.size>1||
      !(stamp<=now&&now-stamp<48*3600000)||typeof item.status!=='string')continue;
   const note=String(item.shortComment||'').slice(0,500);
   rows.push({team:group.displayName,athlete:[...ids][0]??null,player:athlete.displayName,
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
  const rows=injuryRows(await res.json(),now);
  data={...data,status:rows.length?'REPORTED':'NO_RECENT_REPORTS',rows};
 }catch{}
 if(read===fetch)cache.set(sport,{until:now+20000,data});
 return data;
}
