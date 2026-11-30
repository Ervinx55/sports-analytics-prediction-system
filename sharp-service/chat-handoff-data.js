export const SCHEMA='edge-lab-chat-handoff-v1';
const enumOf=(value,choices)=>{if(!choices.includes(value))throw Error('Unsupported value: '+String(value).slice(0,40));return value;};
const text=(value,size)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>size||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value))throw Error('Missing or invalid text.');return value.trim();};
const lookup=value=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const stamp=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))throw Error('Use a full ISO date/time with zone.');
 return new Date(value).toISOString();
};
function candidate(value,now){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid candidate.');
 const sport=enumOf(value.sport,['NBA','NFL','NHL','MLB','NCAAF','NCAAB','WNBA','OTHER']);
 const event=text(value.event,110),startsAt=stamp(value.startsAt),subject=text(value.subject,100),market=text(value.market,80);
 const period=enumOf(value.period,['full game','first half','second half','first quarter','regulation','other']),side=enumOf(value.side,['over','under','home','away','yes','no','team']);
 const line=value.line;
 if(line!==null&&(!Number.isFinite(line)||Math.abs(line)>2000))throw Error('Line must be a number, or null for a moneyline.');
 const odds=value.odds,book=value.book==null?null:text(value.book,60),observedAt=value.observedAt==null?null:stamp(value.observedAt);
 if(odds!==null&&(!Number.isInteger(odds)||Math.abs(odds)<100||Math.abs(odds)>100000||!book||!observedAt))throw Error('A price must have valid American odds, a book, and an observation time.');
 if(odds===null&&observedAt!==null)throw Error('Leave quote time blank when no price was verified.');
 if(observedAt&&(Date.parse(observedAt)>now||Date.parse(observedAt)>=Date.parse(startsAt)))throw Error('Quote time must be pregame and not in the future.');
 const note=value.note==null?null:text(value.note,600);
 let sourceUrl=null;
 if(value.sourceUrl!=null){
  const url=new URL(text(value.sourceUrl,1000));
  if(url.protocol!=='https:'||url.username||url.password)throw Error('Source links must be HTTPS.');
  sourceUrl=url.href;
 }
 const id=JSON.stringify([sport,...[event,subject,market].map(lookup),startsAt,period,side,line,book===null?null:lookup(book)]);
 return {id,sport,event,startsAt,subject,market,period,side,line,book,odds,observedAt,note,sourceUrl,review:'NEW',reviewedAt:null,priceConflict:false};
}
export function readHandoff(raw,now=Date.now()){
 if(typeof raw!=='string'||raw.length>130000)throw Error('Paste a packet under 130,000 characters.');
 const source=raw.trim(),wrapped=/^```(?:json)?\s+([\s\S]+?)\s+```$/i.exec(source);
 let packet;try{packet=JSON.parse(wrapped?.[1]??source);}catch{throw Error('Paste the JSON packet from ChatGPT.');}
 if(packet?.schema!==SCHEMA||!Array.isArray(packet.candidates)||packet.candidates.length>100)throw Error('Use an Edge Lab packet with up to 100 candidates.');
 return packet.candidates.map((entry,index)=>{try{return candidate(entry,now);}catch(e){throw Error(`Candidate ${index+1}: ${e.message}`);}});
}
export function restoreHandoff(raw,now=Date.now()){
 if(!raw)return [];
 const values=JSON.parse(raw);
 if(!Array.isArray(values)||values.length>100)throw Error('Stored queue unavailable.');
 return values.map(value=>{
  const clean=candidate(value,now);
  const review=enumOf(value.review,['NEW','WATCH','PASS','CHECK PRICE']);
  return {...clean,review,priceConflict:value.priceConflict===true||review==='CHECK PRICE',reviewedAt:value.reviewedAt?stamp(value.reviewedAt):null};
 });
}
export function mergeHandoff(existing,incoming){
 const rows=new Map(existing.map(entry=>[entry.id,entry]));let added=0,refreshed=0,conflicts=0,unchanged=0;
 for(const entry of incoming){
  const old=rows.get(entry.id);
  if(!old){rows.set(entry.id,entry);added++;continue;}
  const oldStamp=Date.parse(old.observedAt??'')||0,nextStamp=Date.parse(entry.observedAt??'')||0;
  if(nextStamp>oldStamp){rows.set(entry.id,entry);refreshed++;}
  else if(nextStamp!==0&&nextStamp===oldStamp&&entry.odds!==old.odds){rows.set(entry.id,{...old,review:'CHECK PRICE',reviewedAt:null,priceConflict:true});conflicts++;}
  else unchanged++;
 }
 if(rows.size>100)throw Error('The queue holds up to 100 rows. Export a copy and remove old rows first.');
 return {entries:[...rows.values()],added,refreshed,conflicts,unchanged};
}
export function reviewHandoff(entries,id,review,now=Date.now()){
 enumOf(review,['WATCH','PASS','NEW']);
 const entry=entries.find(row=>row.id===id);
 if(!entry||Date.parse(entry.startsAt)<=now)throw Error('Cannot change a review after the event starts.');
 if(entry.priceConflict&&review!=='PASS')throw Error('Import a newer quote before marking a price conflict WATCH.');
 return entries.map(row=>row.id===id?{...row,review,reviewedAt:new Date(now).toISOString()}:row);
}
export function quoteState(row,now=Date.now()){
 if(Date.parse(row.startsAt)<=now)return 'Past start · not active';
 if(row.priceConflict)return 'Conflicting quotes · verify at book';
 if(row.odds===null||!row.observedAt)return 'No recorded price';
 if(now-Date.parse(row.observedAt)>=600000)return 'Recorded quote expired';
 return 'Recorded quote · verify at book';
}
