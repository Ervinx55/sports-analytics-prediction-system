import {picks,mixed51,singles27} from './dec27.js';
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
mount(27,singles27,Object.fromEntries(singles27.map(l=>[l.key,l.matchup])),[picks,mixed51]);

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
 for(const [sport,kind,title] of [['NFL','props','NFL player props'],['NBA','props','NBA player props'],['NBA','games','NBA games'],['NFL','games','NFL games']]){
  const group=legs.filter(l=>l.sport===sport&&l.kind===kind);
  if(!group.length)continue;
  add(detail,'h3',title).style.cssText='font-size:1em;margin:10px 0 4px';
  const list=add(detail,'ul','');
  list.style.cssText='padding-left:20px;margin:0';
  for(const leg of group){
   const item=add(list,'li',(leg.live?'Live pick · ':'')+leg.label);
   const status=grade(leg);
   if(status==='Pending')continue;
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
 const heading=add(box,archived?'h2':'summary','Dec '+day+' · '+sport+' singles · '+visible.length);
 heading.style.cssText='font-size:1.1rem;margin:0';
 add(box,'small','Kalshi · Paper grades only · Excluded from model performance');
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
   add(top,'small',(leg.live?'Live pick · ':'')+matchups[leg.key]).style.color='var(--muted)';
   const status=grade(leg);
   const badge=add(top,'strong',status.toUpperCase());
   badge.style.cssText='font-size:.78rem;color:'+({Win:'var(--mint)',Loss:'var(--red)',DNP:'var(--amber)',Pending:'var(--muted)'})[status];
   add(item,'strong',leg.label);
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

 const toggles=new Map();
 for(const el of document.querySelectorAll('details[data-dec'+day+']')){
  toggles.set(el.dataset['dec'+day],el.open);
  el.remove();
 }
 box.replaceChildren();
 box.remove();
 if(!['NBA','NFL'].includes(sport))return;
 if(day===27){
  const mount=document.querySelector('[data-reviewed-slips-mount]');
  const published=late?'':tickets.filter(t=>t.some(l=>grade(l)==='Pending')).map(t=>t.length).join(',');
  if(mount)mount.setAttribute('data-dec27-active',published);
 }
 if(hub){
  for(const legs of tickets){
   if(legs===games&&sport!=='NBA')continue;
   const grades=legs.map(grade);
   const pending=grades.filter(g=>g==='Pending').length;
   const settled=grades.includes('Loss')?'Loss':pending?'Pending':grades.includes('DNP')?'Review DNP':'Win';
   const title=day===27?'NBA + NFL · '+legs.length+' legs · Draft'+(legs===mixed51?' · 12 live picks':''):legs===all?'NBA + NFL · 13 legs · Order filled · Settled loss':'NBA · 8 legs · Game slip';
   const record=legs.length>=13?' · '+grades.filter(g=>g==='Win').length+' won · '+grades.filter(g=>g==='Loss').length+' lost':'';
   card('Dec '+day+' · Kalshi · '+title,legs,'Box-score grade · '+settled+record+' · '+(legs.length-pending)+'/'+legs.length+' resolved · Excluded from model results',toggles.get(String(legs.length))??(day===27?legs===mixed51:legs.length===13));
   const panel=late||!pending?archive:active;
   const detail=box.lastElementChild;
   detail.dataset['dec'+day]=String(legs.length);
   detail.id=day===27?(legs===mixed51?'dec27-51':'dec27-mixed'):'dec26-'+legs.length;
   const jump=add(detail,'a','Direct link');
   jump.href='#'+detail.id;
   panel.prepend(detail);
  }
  if(late||singles.every(l=>grade(l)!=="Pending"))showSingles(sport,'board',true);
 }else if(!late)showSingles(sport,kind,false);
}
async function refresh(){
 if(!hub&&Date.now()>=cutoff){render();return;}
 try{
  const response=await fetch('/api/slipfinals',{cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('No finals');
  const payload=await response.json();
  const data=day===26?payload:payload.dec27;
  if(data?.slip===id)for(const leg of singles){
   const r=data.results?.[leg.key];
   if(/^https:\/\/www\.espn\.com\/(nba|nfl)\/boxscore\/_\/gameId\/\d+$/.test(r?.source))results[leg.key]=r;
  }
 }catch{/* Retain the last verified box scores while offline. */}
 render();
 if(singles.some(l=>grade(l)==='Pending'))setTimeout(refresh,180000);
}
if(shell){
 const observer=new MutationObserver(render);
 observer.observe(shell,{subtree:true,attributes:true,attributeFilter:['data-edge-sport','aria-pressed']});
 render();
 if(Date.now()<cutoff)setTimeout(render,Math.min(2147483647,cutoff-Date.now()+100));
 if(hub||Date.now()<cutoff)refresh();
}

}
