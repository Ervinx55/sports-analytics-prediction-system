// Empty only when each day of the entire board window was checked.
const paths={MLS:'soccer/usa.1',WNBA:'basketball/wnba'};
export async function emptyLeagueWindow(league,start,end,now,read=fetch){
 const a=Date.parse(start),b=Date.parse(end);
 if(!Object.hasOwn(paths,league)||!(a<=now&&now-a<=3600000&&b-a===172800000))return false;
 try{
  const signal=AbortSignal.timeout(4500);
  const days=await Promise.all([-1,0,1,2].map(async offset=>{
   const date=new Date(a+offset*86400000).toISOString().slice(0,10).replaceAll('-','');
   const response=await read('https://site.api.espn.com/apis/site/v2/sports/'+paths[league]+'/scoreboard?dates='+date+'&limit=1000',{signal,redirect:'error'});
   if(!response.ok)return false;
   const body=await response.json();
   return body.leagues?.some(l=>l.slug===paths[league].split('/')[1])&&Array.isArray(body.events)&&!body.events.length;
  }));
  return days.every(Boolean);
 }catch{return false;}
}
