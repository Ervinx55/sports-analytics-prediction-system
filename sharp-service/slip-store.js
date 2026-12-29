// Device-only research sandbox. Never used as a price or approval source.
const key='edge-lab.drafts.v1';
export function readDrafts(){
 try{
  const data=JSON.parse(localStorage.getItem(key)||'{}');
  if(!Array.isArray(data.legs)||!Array.isArray(data.saved))throw Error();
  return data;
 }catch{return {legs:[],saved:[]};}
}
export function writeDrafts(data){
 try{localStorage.setItem(key,JSON.stringify(data));return true;}catch{return false;}
}
export function addLeg(row,description,now=Date.now()){
 const data=readDrafts();
 if(row.scheduleConflict||!row.eventID||!(Date.parse(row.startsAt)>now)||row.available===false||row.quoteConflict||
    !['game','reg','1h'].includes(row.period)||row.freshness!=='CURRENT')return 'Needs a current quote with a verified period';
 if(data.legs.some(l=>l.id===row.id))return 'Already in builder';
 if(data.legs.length>=8)return 'Builder full';
 data.legs.push({id:row.id,sport:row.sport,event:row.eventID,description,startsAt:row.startsAt,book:row.book,
  ...(typeof row.why==='string'?{why:row.why.slice(0,800),risk:String(row.risk||'').slice(0,400)}:{})});
 return writeDrafts(data)?'Added to builder':'Storage unavailable';
}
