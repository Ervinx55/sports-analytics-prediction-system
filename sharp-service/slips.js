import {whyLeg} from './play-context.js';
import {readDrafts,writeDrafts} from './slip-store.js';
import {mountSlipPostgame,gradeLeg,gradeDraft} from './slip-postgame.js';
import {formatCentralTime} from './ui-format.js';

const $=id=>document.getElementById(id);
const sport=new URLSearchParams(location.search).get('sport')?.toUpperCase()||'NBA';
const league=/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(sport)?sport:'NBA';
const home={NBA:'/nba.html',NFL:'/nfl.html',MLB:'/dashboard'}[league];
const [board,games,props,slips]=document.querySelectorAll('.edge-view-nav a');
document.querySelector('[data-edge-shell]').dataset.edgeSport=league;
props.hidden=!home;
 board.href=home||'/nba.html';
 if(!home)board.textContent='NBA Board';
games.href='/research.html?kind=games&sport='+league;
props.href=league==='MLB'?'/dashboard#props':'/research.html?kind=props&sport='+league;
slips.href='/slips.html?sport='+league;
for(const link of document.querySelectorAll('[data-edge-sport-link]'))link.href='/slips.html?sport='+link.dataset.edgeSportLink+location.hash;
function add(parent,tag,text){
 const node=document.createElement(tag);
 node.textContent=text;parent.append(node);return node;
}
function store(data){
 const ok=writeDrafts(data);
 if(!ok)$('workspace-status').textContent='Storage unavailable. Changes were not saved.';
 return ok;
}
function showLeg(parent,leg){
 const row=add(parent,'article','');
 add(row,'strong',leg.description);
 add(row,'p',(Date.parse(leg.startsAt)<=Date.now()?'Started · ':'')+formatCentralTime(leg.startsAt));
 whyLeg(row,leg.why?'At save time · '+leg.why:null,leg.risk);
 return row;
}
let gradesLoaded=false;
function render(){
 const hash=location.hash.slice(1);
 const direct=document.getElementById(hash);
 const ticket=direct?.closest('#paper-archive, #active')&&/^(kalshi-20261226|dec29-5|dec28-4|dec28-8|dec27-mixed|dec27-51|dec27-11|dec27-12|dec27-6|dec26-8|dec26-13)$/.test(hash);
 const panel=ticket?(direct.closest('#active')?'active':'graded'):
  ['singles','results'].includes(hash)?'graded':['saved','builder','graded'].includes(hash)?hash:'active';
 $('single-archive').hidden=hash!=='singles';
 $('combo-archive').hidden=hash==='singles'||hash==='results';
 $('result-summary').hidden=hash==='singles';
 $('grade-history').hidden=hash==='singles'||hash==='results';
 for(const link of $('graded').querySelectorAll('.flow-links a')){
  if(link.hash===(ticket?'#graded':location.hash))link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 }
 if(hash==='results')requestAnimationFrame(()=>$('result-summary').scrollIntoView());
 if(ticket){
  if(direct.tagName==='DETAILS')direct.open=true;
  requestAnimationFrame(()=>direct.scrollIntoView({block:'start'}));
 }
 for(const el of document.querySelectorAll('[data-panel]'))el.hidden=el.id!==panel;
 for(const link of document.querySelectorAll('[data-edge-sport-link]'))link.hash=['singles','results'].includes(hash)?hash:panel;
 for(const link of document.querySelectorAll('.slip-tabs a')){
  if(link.hash==='#'+panel)link.setAttribute('aria-current','page');
  else link.removeAttribute('aria-current');
 }
 $('workspace-status').textContent='';
 if(panel==='graded'&&!gradesLoaded){
  gradesLoaded=true;
  mountSlipPostgame({mount:$('grade-history'),performance:$('performance')});
 }
 const data=readDrafts();
 document.querySelector('.slip-tabs a[href="#builder"]').textContent='Builder ('+data.legs.length+')';
 const target=$('legs');target.replaceChildren();
 for(const [i,leg] of data.legs.entries()){
  add(showLeg(target,leg),'button','Remove').onclick=()=>{
   data.legs.splice(i,1);if(store(data))render();
  };
 }
 const mixed=new Set(data.legs.map(l=>l.book)).size>1;
 const shared=new Set(data.legs.map(l=>l.event)).size<data.legs.length;
 if(mixed||shared)add(target,'p','Check platform compatibility and shared games. Combined payout is unverified.');
 add(target,'p',data.legs.length+' of 8 legs · At least two upcoming selections required.');
 $('save-slip').disabled=data.legs.length<2||data.legs.some(l=>!(Date.parse(l.startsAt)>Date.now()));
 $('save-slip').onclick=()=>{
  if(data.legs.some(l=>!(Date.parse(l.startsAt)>Date.now())))return render();
  data.saved.unshift({time:new Date().toISOString(),legs:data.legs});
  data.legs=[];
  if(store(data))location.hash='saved';
 };
 const list=$('saved-list');list.replaceChildren();
 if(!data.saved.length)add(list,'p','No saved slips yet.');
 for(const [i,slip] of data.saved.entries()){
  const item=add(list,'details','');
  add(item,'summary',slip.legs.length+' legs · '+formatCentralTime(slip.time));
  for(const leg of slip.legs)showLeg(item,leg);
  add(item,'button','Remove saved slip').onclick=()=>{
   data.saved.splice(i,1);if(store(data))render();
  };
 }
}
// Tickets can move between Active and Graded after results arrive.
const ticketObserver=new MutationObserver(()=>{
 if(/^#(kalshi-20261226|dec29-5|dec28-4|dec28-8|dec27-mixed|dec27-51|dec27-11|dec27-12|dec27-6|dec26-8|dec26-13)$/.test(location.hash))render();
});
for(const root of [$('active'),$('paper-archive')])ticketObserver.observe(root,{childList:true});
window.addEventListener('hashchange',render);
window.addEventListener('pageshow',render);
window.addEventListener('storage',render);
render();

const quoteNote=$('kalshi-20261226');
if (quoteNote) {
 const legs=[
  ['Jonathan Taylor','rushing_yards','OVER',39.5],
  ['Justin Jefferson','receptions','OVER',4.5],
  ['Julius Randle','points','OVER',14.5],
  ['BKN','moneyline','HOME',null],
  ['CHI','spread','HOME',7.5]
 ].map(([key,market,side,line])=>({key,market,side,line,result:null}));
 const status=quoteNote.querySelector('[data-grade]');
 const items=[...quoteNote.querySelectorAll('li')];
 const names=items.map(item=>item.textContent);
 const cutoff=Date.parse('2026-12-27T00:00:00-06:00');
 function paint(warning=''){
  const grade=gradeDraft({legs});
  const count=legs.filter(l=>l.result).length;
  const archived=grade!=='PENDING'||Date.now()>=cutoff;
  if(archived && quoteNote.parentNode!==$('paper-archive')){
   $('paper-archive').append(quoteNote);
   const link=add($('active'),'a','Dec 26 · View Kalshi paper slip in Graded');
   link.href='#'+quoteNote.id;
  }
  status.textContent='Paper grade · '+grade+' · '+count+'/5 settled'+warning;
  legs.forEach(({key,result},i)=>{
   const item=items[i];
   item.textContent=gradeLeg(legs[i])+' · '+names[i];
   if(!result)return;
   const value=result.didNotPlay?'Did not play':result.actual??((key==='BKN'?'NO ':'DET ')+result.away+' – '+key+' '+result.home);
   const link=add(item,'a',' · Final '+value);
   link.href=result.source;
  });
 }
 async function sync(){
  let warning='';
  try{
   const response=await fetch('/api/slipfinals',{cache:'no-store',signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw Error('Unavailable');
   const data=await response.json();
   if(data.slip!==quoteNote.id||!data.results)throw Error('Missing results');
   for(const leg of legs){
    const r=data.results[leg.key];
    if(!r||!/^https:\/\/www\.espn\.com\/(nba|nfl)\/boxscore\/_\/gameId\/\d+$/.test(r.source))continue;
    const team=leg.side==='HOME';
    if(team?(Number.isInteger(r.home)&&Number.isInteger(r.away)):(Number.isInteger(r.actual)||r.didNotPlay===true))leg.result=r;
   }
   if(data.partial)warning=' · Some box scores unavailable. Retrying.';
  }catch{warning=' · Results temporarily unavailable. Retrying.';}
  paint(warning);
  if(legs.some(l=>!l.result))setTimeout(sync,180000);
 }
 paint();
 if(Date.now()<cutoff)setTimeout(()=>paint(),cutoff-Date.now()+100);
 sync();
}
