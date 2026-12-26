import {readDrafts,writeDrafts} from './slip-store.js';
import {mountSlipPostgame} from './slip-postgame.js';
import {formatCentralTime} from './ui-format.js';

const $=id=>document.getElementById(id);
const sport=new URLSearchParams(location.search).get('sport')?.toUpperCase()||'NBA';
const league=/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(sport)?sport:'NBA';
const home={NBA:'/nba.html',NFL:'/nfl.html',MLB:'/dashboard'}[league];
const [board,games,props,slips]=document.querySelectorAll('.edge-view-nav a');
document.querySelector('[data-edge-shell]').dataset.edgeSport=league;
board.hidden=props.hidden=!home;
if(home)board.href=home;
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
 return row;
}
let gradesLoaded=false;
function render(){
 const panel=['saved','builder','graded'].includes(location.hash.slice(1))?location.hash.slice(1):'active';
 for(const el of document.querySelectorAll('[data-panel]'))el.hidden=el.id!==panel;
 for(const link of document.querySelectorAll('[data-edge-sport-link]'))link.hash=panel;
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
window.addEventListener('hashchange',render);
window.addEventListener('pageshow',render);
window.addEventListener('storage',render);
render();
// Retire the dated Kalshi note at midnight in Chicago, including on open tabs.
const quoteNote = $('kalshi-20261226');
if (quoteNote) {
 const expires = Date.parse('2026-12-27T00:00:00-06:00');
 const retireNote = () => {
  const remaining = expires - Date.now();
  if (remaining <= 0) quoteNote.remove();
  else setTimeout(retireNote, Math.min(remaining, 86400000));
 };
 retireNote();
}
