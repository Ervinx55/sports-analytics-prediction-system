// Confirm an empty window only on the official league schedule. Any uncertainty
// falls through to the existing quote providers, including postseason dates.
export async function emptyMlbWindow(start,end,now=Date.now(),read=fetch){
 const from=Date.parse(start),to=Date.parse(end);
 if(!(from<=now&&now-from<=3600000&&to-from===48*3600000))return false;
 const day=time=>new Date(time).toISOString().slice(0,10);
 const url=new URL('https://statsapi.mlb.com/api/v1/schedule');
 url.search=new URLSearchParams({sportId:'1',startDate:day(from-86400000),endDate:day(to+86400000)});
 try{
  const response=await read(url,{redirect:'error',signal:AbortSignal.timeout(2500)});
  if(!response.ok)return false;
  const data=await response.json();
  return data.totalGames===0&&data.totalItems===0&&Array.isArray(data.dates)&&!data.dates.length;
 }catch{return false;}
}
