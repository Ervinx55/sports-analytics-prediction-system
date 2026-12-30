import {appendGameMatchup} from './game-card-view.js';
import {appendSummaryPortrait} from './player-portraits.js';
import {singles29} from './dec29.js';
import {whyLeg} from './play-context.js';
import {filled4,filled8,singles28} from './dec28.js';
import {picks,mixed51,defense6,nba12,nba11,singles27} from './dec27.js';
// One shared set of game legs. Keep published tickets out of model performance.
const games = [
 ['CHI','Detroit at Chicago · Bulls +8.5',r=>r.home+8.5>r.away],
 ['CHI','Chicago team total · Over 101.5',r=>r.home>101.5],
 ['BKN','New Orleans at Brooklyn · Under 237.5',r=>r.home+r.away<237.5],
 ['BKN','Brooklyn Nets to win',r=>r.home>r.away],
 ['DAL','Phoenix at Dallas · Over 204.5',r=>r.home+r.away>204.5],
 ['DAL','Dallas Mavericks to win',r=>r.home>r.away],
 ['LAC','Memphis team total · Over 100.5',r=>r.away>100.5],
 ['LAC','Memphis Grizzlies to win',r=>r.away>r.home]
].map(([key,label,hit])=>({key,label,hit,sport:'NBA',kind:'games'}));
const props = [
 ['NFL','Jayden Daniels','WAS · Under 224.5 passing yards',r=>r.actual<225],
 ['NFL','Kirk Cousins','MIN · 175+ passing yards',r=>r.actual>=175],
 ['NFL','T.J. Hockenson','MIN · 25+ receiving yards',r=>r.actual>=25],
 ['NBA','Daniss Jenkins','DET · 2+ assists',r=>r.actual>=2],
 ['NBA','Josh Giddey','CHI · Under 11.5 assists',r=>r.actual<12]
].map(([sport,key,description,hit])=>({sport,key,label:key+' · '+description,hit,kind:'props'}));
const all=[...props,...games];
// The five-leg quote shares the Brooklyn ML with both longer tickets.
const singles=[
 ...[
  ['NFL','Jonathan Taylor','IND · 40+ rushing yards',40],
  ['NFL','Justin Jefferson','MIN · 5+ receptions',5],
  ['NBA','Julius Randle','BKN · 15+ points',15]
 ].map(([sport,key,description,line])=>({key,sport,kind:'props',label:key+' · '+description,hit:r=>r.actual>=line})),
 {sport:'NBA',kind:'games',key:'CHI',label:'Detroit at Chicago · Bulls +7.5',hit:r=>r.home+7.5>r.away},
 ...all
];
const matchups={
 'Jonathan Taylor':'CIN at IND','Justin Jefferson':'WAS at MIN','Julius Randle':'NOP at BKN',
 'Jayden Daniels':'WAS at MIN','Kirk Cousins':'WAS at MIN','T.J. Hockenson':'WAS at MIN',
 'Daniss Jenkins':'DET at CHI','Josh Giddey':'DET at CHI',
 CHI:'DET at CHI',BKN:'NOP at BKN',DAL:'PHX at DAL',LAC:'MEM at LAC'
};
mount(26,singles,matchups,[games,all]);
mount(27,singles27,Object.fromEntries(singles27.map(l=>[l.key,l.matchup])),[picks,mixed51,defense6,nba12,nba11]);

mount(28,singles28,Object.fromEntries(singles28.map(l=>[l.key,l.matchup])),[filled4,filled8]);

mount(29,singles29,Object.fromEntries(singles29.map(l=>[l.key,l.matchup])),[singles29]);

function mount(day,singles,matchups,tickets){
const id='kalshi-202612'+day;
const shell=document.querySelector('[data-edge-shell]');
const active=document.getElementById('active');
const archive=document.getElementById('paper-archive');
const hub=!!(active&&archive);
const cutoff=Date.parse('2026-12-'+(day+1)+'T00:00:00-06:00');
const box=document.createElement(hub?'section':'details');
box.setAttribute('aria-label','December '+day+' Kalshi singles');
box.style.cssText='margin:12px 0;line-height:1.55;overflow-wrap:anywhere';
const results={};
// Box-score settlement rebuilds the cards. Preserve the reader's open analysis
// separately for a single and each ticket that shares the same selection.
const disclosures=new Map();
function showReview(item,leg,view){
 const key=view+'|'+leg.label;
 const prior=disclosures.get(key);
 const next=whyLeg(item,leg.why,leg.risk);
 next.open=prior?.open??false;
 disclosures.set(key,next);
}

// Refresh only the progress text so expanded tickets and scroll position survive.
const fields=[],headers=[];
let snapshot,offline=false,loading=false,timer;
function track(parent,leg,badge){
 if(day<27||grade(leg)!=='Pending')return;
 const el=add(parent,'small','Checking scoreboard…');
 el.style.cssText='display:block;font-size:.85rem;line-height:1.45;overflow-wrap:anywhere;margin-bottom:5px';
 fields.push({el,leg,badge});
}
function checked(parent){
 if(day<27)return;
 const el=add(parent,'small','');
 el.style.cssText='display:block;font-size:.8rem;color:var(--muted);margin:6px 0';
 headers.push(el);
}
function paint(){
 const stale=offline||!snapshot||Date.now()-snapshot.checked>90000;
 const time=(date,seconds=false)=>new Date(date).toLocaleTimeString('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',...(seconds?{second:'2-digit'}:{})})+' CT';
 for(const el of headers)el.textContent=!fields.length?'':(snapshot?'ESPN · Checked '+time(snapshot.checked,true):'ESPN')+
  (offline||snapshot&&stale?' · Delayed, retrying…':(snapshot?.partial?' · Partial feed':'')+' · Auto-updates every 30s');
 for(const {el,leg:p,badge} of fields){
  const e=snapshot?.events?.[p.matchup];
  const live=e?.state==='in',final=e?.state==='post';
  el.style.color='var(--muted)';
  if(badge)badge.textContent=live&&!stale?'LIVE':'PENDING';
  if(!e){el.textContent=snapshot||offline?'Score unavailable · Retrying':'Checking scoreboard…';continue;}
  if(!live&&!final){
   el.textContent=e.state==='pre'&&!/delay|postpon|cancel/i.test(e.clock)?'Starts '+time(e.start):e.clock||'Awaiting start';
   continue;
  }
  const scored=Number.isInteger(e.away)&&Number.isInteger(e.home);
  const score=scored?p.away+' '+e.away+' – '+p.home+' '+e.home:'Score pending';
  const parts=[stale?'Last known':final?'Final · Verifying':'Live',e.clock,score];
  if(p.player){
   const v=e.players[p.player];
   if(Number.isInteger(v)){
    const need=Math.ceil(p.line)-v;
    parts.push(v+' '+p.market);
    parts.push(p.side==='over'?(need<=0?'Target reached':need+' short'):(need<=0?'Over limit':(need-1)+' to spare'));
   }else parts.push('Stat pending');
  }else if(scored){
   if(p.market==='total'||p.market==='team total'){
    const teamTotal=p.market==='team total';
    const n=teamTotal?e[p.team===p.home?'home':'away']:e.away+e.home,need=Math.ceil(p.line)-n;
    parts.push(teamTotal?p.team+' '+n+' points':n+' total',p.side==='over'?(need<=0?'Target reached':need+' short'):(need<=0?'Over limit':(need-1)+' to spare'));
   }else if(p.market==='moneyline')parts.push(e.home===e.away?'Tied':p.hit(e)?'Leading':'Trailing');
   else parts.push(p.hit(e)?'Covering':'Outside spread');
  }
  el.textContent=parts.filter(Boolean).join(' · ');
  if(stale||final)continue;
  const value=e.players[p.player];
  if(p.player?Number.isInteger(value):scored){
   el.style.color=p.hit(p.player?{actual:value}:e)?'var(--mint)':'var(--amber)';
  }
 }
}
async function poll(){
 if(loading)return;
 clearTimeout(timer);
 if((document.hidden&&snapshot)||Date.now()>cutoff+6*3600000||singles.every(l=>grade(l)!=='Pending'))return;
 loading=true;
 try{
  const res=await fetch('/api/dashboard?slipfinals=1&live=1&day='+day,{cache:'no-store',signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error();
  const data=await res.json();
  if(data.slip!==id||!data.events||!Number.isFinite(data.checked)||!Object.keys(data.events).length)throw Error();
  if(snapshot&&data.checked<snapshot.checked)throw Error();
  snapshot=data;
  offline=false;
 }catch{offline=true;}
 finally{loading=false;timer=setTimeout(poll,30000);paint();}
}

function add(parent,tag,text){
 const el=document.createElement(tag);
 el.textContent=text;
 parent.append(el);
 return el;
}
function grade(leg){
 const r=results[leg.key];
 if(!r)return 'Pending';
 if(r.didNotPlay)return 'DNP';
 if(leg.kind==='games' ? ![r.away,r.home].every(Number.isInteger) : !Number.isInteger(r.actual))return 'Pending';
 return leg.hit(r)?'Win':'Loss';
}
function card(title,legs,note,expanded){
 const detail=add(box,'details','');
 detail.style.cssText='border:1px solid #8899aa66;border-radius:14px;padding:12px 16px;margin:8px 0';
 detail.open=expanded;
 const heading=add(detail,'summary',title);
 heading.style.cssText='cursor:pointer;font-weight:700';
 add(detail,'small',note);
 if(legs.some(l=>grade(l)==='Pending'))checked(detail);
 for(const [sport,kind,title] of [['NFL','props','NFL player props'],['NBA','props','NBA player props'],['NBA','games','NBA games'],['NFL','games','NFL games']]){
  const group=legs.filter(l=>l.sport===sport&&l.kind===kind);
  if(!group.length)continue;
  add(detail,'h3',title).style.cssText='font-size:1em;margin:10px 0 4px';
  const list=add(detail,'ul','');
  list.style.cssText='padding-left:20px;margin:0';
  for(const leg of group){
   const item=add(list,'li','');
   if(leg.portraitID)appendSummaryPortrait(item,leg.portraitID);
   add(item,'span',(leg.live?'Live pick · ':'')+leg.label);
   showReview(item,leg,tickets.indexOf(legs));
   const status=grade(leg);
   if(status==='Pending'){track(item,leg);continue;}
   const r=results[leg.key];
   const value=r.didNotPlay?'':leg.kind==='games'?r.away+'–'+r.home:r.actual;
   const source=add(item,'a',' · '+status+' '+value);
   source.href=r.source;
  }
 }
 
}
function showSingles(sport,kind,archived){
 const visible=singles.filter(l=>l.sport===sport&&(kind==='board'||l.kind===kind));
 if(!visible.length)return;
 if(day>=28&&!archived&&!box.dataset.shown){box.open=true;box.dataset.shown='1';}
 const heading=add(box,archived?'h2':'summary','Dec '+day+' · '+sport+' singles · '+visible.length);
 heading.style.cssText='font-size:1.1rem;margin:0';
 add(box,'small','Kalshi · Paper grades only · Excluded from model performance');
 checked(box);
 for(const category of ['props','games']){
  const picks=visible.filter(l=>l.kind===category);
  if(!picks.length)continue;
  if(kind==='board'){
   const group=add(box,'h3',category==='props'?'Player props':'Games');
   group.style.cssText='font-size:1rem;margin:12px 0 4px';
  }
  const grid=add(box,'div','');
  grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,255px),1fr));gap:10px;margin-top:8px';
  for(const leg of picks){
   const item=add(grid,'article','');
   item.dataset.single=leg.label;
   item.style.cssText='display:flex;flex-direction:column;gap:6px;background:var(--panel,#191f26);border:1px solid var(--line,#394149);border-radius:12px;padding:12px;min-width:0';
   const top=add(item,'div','');
   top.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap';
   if(leg.away&&leg.home&&!leg.live)appendGameMatchup(top,{sport:leg.sport,away:leg.away,home:leg.home,separator:'at',compact:true,tag:'small',className:'match'});
   else add(top,'small',(leg.live?'Live pick · ':'')+matchups[leg.key]).style.color='var(--muted)';
   const status=grade(leg);
   const badge=add(top,'strong',status.toUpperCase());
   badge.style.cssText='font-size:.78rem;color:'+({Win:'var(--mint)',Loss:'var(--red)',DNP:'var(--amber)',Pending:'var(--muted)'})[status];
   const identity=leg.portraitID?add(item,'div',''):item;
   if(leg.portraitID){
    identity.className='ink-summary-identity';
    appendSummaryPortrait(identity,leg.portraitID);
   }
   add(identity,'strong',leg.label);
   showReview(item,leg,'single');
   if(day===29)add(item,'small','5-leg filled · Tracking only');
   if(day===28)add(item,'small',filled4.includes(leg)?'4-leg filled · 8-leg filled':'8-leg filled');
   track(item,leg,badge);
   if(status!=='Pending'){
    const r=results[leg.key];
    const final=r.didNotPlay?'Did not play':category==='games'?r.away+'–'+r.home:String(r.actual);
    const link=add(item,'a','Final · '+final);
    link.href=r.source;
   }
  }
 }
 if(archived)(document.getElementById('single-archive')||archive).prepend(box);
 else {
  const anchor=kind==='board'?document.getElementById('reviewed-slips'):document.getElementById('scope-form');
  (anchor||shell).after(box);
 }
}
let previous='';
function render(){
 const sport=shell.dataset.edgeSport;
 const kind=shell.dataset.edgeView==='research'?document.querySelector('[data-kind][aria-pressed="true"]')?.dataset.kind:'board';
 const late=Date.now()>=cutoff;
 const state=JSON.stringify([sport,kind,late,results]);
 if(previous===state)return;
 previous=state;
 fields.length=headers.length=0;

 const toggles=new Map();
 for(const el of document.querySelectorAll('details[data-dec'+day+']')){
  toggles.set(el.dataset['dec'+day],el.open);
  el.remove();
 }
 box.replaceChildren();
 box.remove();
 if(day>=27){
  const mount=document.querySelector('[data-reviewed-slips-mount]');
  const published=late?'':tickets.filter(t=>t.some(l=>grade(l)==='Pending')).map(t=>t.length).join(',');
  if(mount)mount.setAttribute('data-dec'+day+'-active',published);
 }
 if(!hub&&!['NBA','NFL'].includes(sport))return;
 if(hub){
  for(const legs of tickets){
   if((legs===singles29||legs===games||legs===nba12||legs===nba11)&&sport!=='NBA')continue;
   const grades=legs.map(grade);
   const pending=grades.filter(g=>g==='Pending').length;
   const settled=grades.includes('Loss')?'Loss':pending?'Pending':grades.includes('DNP')?'Review DNP':'Win';
   const title=day===29?'NBA · 5 legs · Order filled':day===28?'NBA + NFL · '+legs.length+' legs · Order filled':day===27?((legs===nba12||legs===nba11)?'NBA · ':'NBA + NFL · ')+legs.length+' legs · '+(legs===picks?'Order filled · 13/13 selections verified':'Order filled')+(legs===defense6?' · Defensive matchups':legs===mixed51?' · 12 live picks':''):legs===all?'NBA + NFL · 13 legs · Order filled · Settled loss':'NBA · 8 legs · Game slip';
   const record=day>=27||legs.length>=13?' · '+grades.filter(g=>g==='Win').length+' won · '+grades.filter(g=>g==='Loss').length+' lost':'';
   card('Dec '+day+' · Kalshi · '+title,legs,'Box-score grade · '+settled+record+' · '+(legs.length-pending)+'/'+legs.length+' resolved · Excluded from model results',toggles.get(String(legs.length))??(day>=28?true:day===27?legs===defense6:legs.length===13));
   const panel=late||!pending?archive:active;
   const detail=box.lastElementChild;
   detail.dataset['dec'+day]=String(legs.length);
   detail.id=day>=28?'dec'+day+'-'+legs.length:day===27?(legs===picks?'dec27-mixed':'dec27-'+legs.length):'dec26-'+legs.length;
   const jump=add(detail,'a','Direct link');
   jump.href='#'+detail.id;
   panel.prepend(detail);
  }
  if(late||singles.every(l=>grade(l)!=="Pending"))showSingles(sport,'board',true);
 }else if(!late)showSingles(sport,kind,false);
 paint();
}
async function refresh(){
 if(!hub&&Date.now()>=cutoff){render();return;}
 try{
  const response=await fetch('/api/slipfinals',{cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('No finals');
  const payload=await response.json();
  const data=day===26?payload:payload['dec'+day];
  if(data?.slip===id)for(const leg of singles){
   const r=data.results?.[leg.key];
   if(/^https:\/\/www\.espn\.com\/(nba|nfl)\/boxscore\/_\/gameId\/\d+$/.test(r?.source))results[leg.key]=r;
  }
 }catch{/* Retain the last verified box scores while offline. */}
 render();
 if(singles.some(l=>grade(l)==='Pending'))setTimeout(refresh,180000);
}
if(shell){
 if(day>=27&&(hub||Date.now()<cutoff)){
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){paint();poll();}});
  window.addEventListener('online',poll);
  poll();
 }
 const observer=new MutationObserver(render);
 observer.observe(shell,{subtree:true,attributes:true,attributeFilter:['data-edge-sport','aria-pressed']});
 render();
 if(Date.now()<cutoff)setTimeout(render,Math.min(2147483647,cutoff-Date.now()+100));
 if(hub||Date.now()<cutoff)refresh();
}

}
