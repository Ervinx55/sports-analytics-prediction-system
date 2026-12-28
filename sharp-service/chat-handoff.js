import {connect} from './admin-sync.js';
import {feed} from './admin-feed.js';
import {readHandoff,mergeHandoff,reviewHandoff,restoreHandoff,quoteState,SCHEMA} from './chat-handoff-data.js';

const KEY='edge-lab-chat-handoff-v1';
const el=id=>document.getElementById(id);
const add=(root,tag,txt,cls)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;if(cls)n.className=cls;root.append(n);return n;};
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const date=value=>fmt.format(new Date(value));
const status=(msg,warn=false)=>{el('handoff-status').textContent=msg;el('handoff-status').classList.toggle('warn',warn);};
const prompt=`Prepare an Edge Lab research handoff from only the candidates discussed in this chat. Reply only with valid JSON: {"schema":"${SCHEMA}","candidates":[...]}. Each candidate: sport ("NBA","NFL","NHL","MLB","NCAAF","NCAAB","WNBA","OTHER"), event (short matchup such as DEN @ DET), startsAt (verified ISO timestamp with zone), subject (player, team, or game), market (e.g. rebounds or total), period ("full game","first half","second half","first quarter","regulation","other"), side ("over","under","home","away","yes","no","team"), line (number; null for moneyline), book (sportsbook name, or null), odds (signed American odds as a number, or null), observedAt (verified pregame ISO timestamp with zone, or null), note (one short reason or risk, or null), sourceUrl (direct HTTPS research source, or null). Use over 11.5 for 12+. Include a price only if you know the exact book, line, and observation time. Otherwise set both odds and observedAt to null. Don't guess starts or prices; omit unverifiable candidates. No BUY labels, no account data, no requests to place bets.`;
el('prompt-text').value=prompt;
let entries=[];
const save=connect('chat',()=>entries,next=>{
 entries=restoreHandoff(JSON.stringify(next));render();
},KEY);
feed('chat',async(r,side)=>{
 const candidate={sport:r.sport,event:r.event,startsAt:r.startsAt,subject:r.subject,market:r.market,
  period:'full game',side,line:r.line,book:r.book,odds:r[side],observedAt:r.observedAt};
 const incoming=readHandoff(JSON.stringify({schema:SCHEMA,candidates:[candidate]}));
 await save(mergeHandoff(entries,incoming).entries);
});
function button(root,title,action,subdued=false){
 const n=add(root,'button',title,subdued?'subdued':null);n.type='button';n.addEventListener('click',action);return n;
}
async function change(row,next){try{await save(reviewHandoff(entries,row.id,next));status('Saved '+next+' for '+row.subject+'.');}catch(e){status(e.message,true);}}
async function remove(row){
 if(!confirm('Remove this candidate from the shared queue?'))return;
 try{await save(entries.filter(x=>x.id!==row.id));status('Removed '+row.subject+'.');}catch(e){status(e.message,true);}
}
function card(parent,row,now,active){
 const c=add(parent,'article',null,'paper-card handoff-card');
 const tags=add(c,'div',null,'handoff-tags');
 add(tags,'span',row.sport,'handoff-tag');add(tags,'span',active?row.review:'PAST START'+(row.review!=='NEW'?' · '+row.review:''),'handoff-tag handoff-review');
 add(c,'h3',`${row.subject} · ${row.side.charAt(0).toUpperCase()+row.side.slice(1)}${row.line===null?'':' '+row.line} ${row.market}`);
 add(c,'p',`${row.event} · ${row.period} · ${date(row.startsAt)}`);
 const q=quoteState(row,now);
 const price=row.odds===null||row.priceConflict?null:(row.odds>0?'+':'')+row.odds+' '+row.book;
 add(c,'p',[q,price,price?date(row.observedAt):null].filter(Boolean).join(' · '),q.includes('expired')||row.priceConflict?'warn':null);
 if(row.note)add(c,'p',row.note);
 if(row.sourceUrl){const link=add(c,'a','Source supplied by ChatGPT');link.href=row.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';}
 const actions=add(c,'div',null,'handoff-actions');
 if(active){if(!row.priceConflict&&row.review!=='WATCH')button(actions,'Mark WATCH',()=>change(row,'WATCH'));if(row.review!=='PASS')button(actions,'Mark PASS',()=>change(row,'PASS'));}
 button(actions,'Remove',()=>remove(row),true);
}
function render(){
 const now=Date.now(),queue=el('queue'),past=el('past'),pastWrap=el('past-wrap');
 queue.replaceChildren();past.replaceChildren();
 const sorted=[...entries].sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||a.subject.localeCompare(b.subject));
 const active=sorted.filter(r=>Date.parse(r.startsAt)>now),old=sorted.filter(r=>Date.parse(r.startsAt)<=now);
 if(!active.length)add(queue,'p','No upcoming candidates. Import a ChatGPT packet to start.');
 for(const r of active)card(queue,r,now,true);
 pastWrap.hidden=!old.length;el('past-title').textContent='Past events ('+old.length+')';
 for(const r of old)card(past,r,now,false);
 el('export-copy').disabled=!entries.length;
}
async function copy(value,field,fallback,message){
 try{await navigator.clipboard.writeText(value);status(message);}
 catch{fallback.hidden=false;fallback.open=true;field.value=value;field.focus();field.select();status('Clipboard unavailable. The text is selected for manual copy.',true);}
}
el('prompt-copy').addEventListener('click',()=>copy(prompt,el('prompt-text'),el('prompt-text').closest('details'),'Prompt copied. Paste it into the research chat.'));
el('packet-form').addEventListener('submit',async event=>{
 event.preventDefault();
 try{
  const incoming=readHandoff(el('packet').value);
  if(!incoming.length)throw Error('No candidates in this packet.');
  const result=mergeHandoff(entries,incoming);await save(result.entries);el('packet').value='';
  status(`${result.added} added · ${result.refreshed} repriced · ${result.conflicts} conflicting · ${result.unchanged} already covered`,result.conflicts>0);
 }catch(e){status(e.message,true);}
});
el('export-copy').addEventListener('click',()=>{
 const candidates=entries.map(({id,...row})=>row);
 const value=JSON.stringify({schema:SCHEMA,candidates},null,2);
 copy(value,el('export-text'),el('export-fallback'),'Review copied. Paste only into a chat you want to share it with.');
});
render();
// Refresh only when a quote or event actually expires; preserve interaction otherwise.
let lastFreshness=entries.map(row=>quoteState(row)).join('|');
setInterval(()=>{
 const next=entries.map(row=>quoteState(row)).join('|');
 if(next!==lastFreshness){lastFreshness=next;render();}
},15000);

