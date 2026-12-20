import {distinctCalls,selectRows,summarize} from './nba-performance-stats.js';
const $=id=>document.getElementById(id);
const endpoint='/api/dashboard?nbaPerformance=1';
const date=(t,time=true)=>new Date(t).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',
 ...(time?{hour:'numeric',minute:'2-digit'}:{})});
const fmt=(n,d=2)=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(d):'—';
const handicap=n=>n===0?'PK':fmt(n,1).replace(/\.0$/,'');
const tone=n=>n>0?'up':n<0?'down':'';
const book=b=>({draftkings:'DraftKings',fanduel:'FanDuel',betmgm:'BetMGM',caesars:'Caesars',bovada:'Bovada'}[b]||b);
function node(tag,text,cls){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 if(cls)el.className=cls;
 return el;
}
let data=null,phase='early',limit=25,loading=false,epoch=0;
function metric(title,value,note,cls){
 const box=node('div');
 box.append(node('span',title),node('strong',value,cls),node('span',note));
 $('metrics').append(box);
}
function draw(points){
 const box=$('chart');
 box.replaceChildren();
 $('sample').textContent=points.length+' settled';
 if(!points.length){
  box.append(node('p','The chart starts when the first prediction settles.','empty'));return;
 }
 const w=Math.max(260,box.clientWidth),h=165;
 const list=[0,...points.map(p=>p.value)],lo=Math.min(...list),hi=Math.max(...list);
 const x=i=>48+(w-58)*i/(list.length-1),y=v=>12+116*((hi-lo)?(hi-v)/(hi-lo):.5);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const add=(name,attrs,label)=>{
  const el=document.createElementNS(svg.namespaceURI,name);
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
  if(label!=null)el.textContent=label;
  svg.append(el);
 };
 svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('role','img');
 svg.setAttribute('aria-label','Cumulative simulated profit in units, ending at '+fmt(list.at(-1)));
 for(const v of new Set([hi,0,lo])){
  if(v!==0&&Math.abs(y(v)-y(0))<16)continue;
  add('line',{x1:48,x2:w-10,y1:y(v),y2:y(v),stroke:v?'#323c45':'#64727f'});
  add('text',{x:0,y:y(v)+4,fill:'#b5bec8','font-size':11},fmt(v,1));
 }
 const color=list.at(-1)<0?'#ff9895':'#aee0c5';
 add('polyline',{points:list.map((v,i)=>x(i)+','+y(v)).join(' '),fill:'none',stroke:color,'stroke-width':2.5,'stroke-linejoin':'round'});
 add('circle',{cx:x(list.length-1),cy:y(list.at(-1)),r:4,fill:color});
 add('text',{x:48,y:156,fill:'#b5bec8','font-size':12},'Start');
 add('text',{x:w-10,y:156,fill:'#b5bec8','text-anchor':'end','font-size':12},date(points.at(-1).at,false));
 box.append(svg);
}
function field(title,value,cls='',style=''){
 const dl=node('dl',null,cls);
 dl.append(node('dt',title),node('dd',value,style));return dl;
}
function card(r,expanded){
 const el=node('details');el.dataset.key=[r.id,r.tip,r.phase,r.strategy].join('/');
 el.open=expanded.has(el.dataset.key);
 const sum=node('summary'),fixture=node('div',null,'fixture'),pick=r.side===1?r.home:r.away;
 const finished=r.homeScore!=null&&r.awayScore!=null;
 fixture.append(node('span',date(r.tip),'sub'),node('b',r.away+' @ '+r.home));
 const result=r.grade[0]+r.grade.slice(1).toLowerCase();
 sum.append(fixture,field('Entry',pick+' '+handicap(r.line)),field('Close',handicap(r.close)),
  field('CLV',fmt(r.clv,1),'',tone(r.clv)),field('Result',result,'outcome',r.grade==='PENDING'?'waiting':tone(r.units)),
  field('Units',fmt(r.units),'returns',tone(r.units)));
 const detail=node('div',null,'details');
 detail.append(field('Recorded',date(r.at)),field('Model spread',pick+' '+fmt(r.model*r.side,2)),
  field('Model edge',fmt(r.line-r.model*r.side,2)+' pts'),field('Book',book(r.book)),
  field('Entry odds',fmt(r.price,0)),field('Closing odds · DK',fmt(r.closePrice,0)),
  field('Final score',finished?r.away+' '+r.awayScore+' · '+r.home+' '+r.homeScore:'—'),
  field('Settled',r.settled?date(r.settled):'—'),
  field('Pinnacle movement',r.movement==null?'Unavailable':r.movement>0?'With pick':r.movement<0?'Against pick':'Flat'),
  field('Rotation adjustment',r.rotation?'Included':'Unavailable'),field('Model version',r.version||'—'));
 el.append(sum,detail);return el;
}
function selected(){return selectRows(data,phase,$('strategy').value,+$('period').value);}
function history(){
 const q=$('search').value.toLowerCase().trim();
 const all=selected(),matches=all.filter(r=>(!$('result').value||r.grade===$('result').value.toUpperCase())&&
  [r.away,r.home,r.away+' @ '+r.home].some(t=>t.toLowerCase().includes(q)));
 $('count').textContent=matches.length+' of '+all.length;
 const expanded=new Set([...document.querySelectorAll('details[open]')].map(el=>el.dataset.key));
 $('ledger').replaceChildren(...matches.slice(0,limit).map(r=>card(r,expanded)));
 if(!matches.length)$('ledger').append(node('p',all.length?'No games match these filters.':'No predictions in this view yet.','empty'));
 $('more').hidden=matches.length<=limit;
}
function render(){
 if(!data)return;
 const list=selected(),m=summarize(list),worker=data.worker;
 for(const id of ['early','pregame'])$(id).setAttribute('aria-pressed',String(phase===id));
 const stale=!worker||Date.parse(data.asOf)-Date.parse(worker.at)>15*60000;
 $('health').className=stale||worker?.warning?'waiting':'up';
 $('health').textContent=(stale?'Collector delayed':worker.warning?'Collector warning':'Collector active')+(worker?' · '+date(worker.at):'');
 $('readTime').textContent='Updated '+date(data.asOf)+' CT';
 $('context').textContent=(phase==='early'?'15–60':'5–8')+' minutes before tip. '+($('strategy').value==='entry'?
  'One forecast per game in this window.':'Only games with matching multi-book quotes appear here.');
 $('metrics').replaceChildren();
 metric('Wins – losses – pushes',[m.wins,m.losses,m.pushes].join(' – '),m.pending+' pending · '+m.voids+' void');
 metric('Net units',fmt(m.units),'1 unit risked per pick',tone(m.units));
 metric('Return on investment',m.roi===null?'—':fmt(m.roi,1)+'%',m.settled+' settled',tone(m.roi));
 metric('Average CLV',m.clv===null?'—':fmt(m.clv)+' pts',m.closes+' closing lines',tone(m.clv));
 renderMarkets();draw(m.running);history();
}
function lock(){
 epoch++;data=null;$('keyword').value='';$('gate').hidden=false;$('board').hidden=true;$('logout').hidden=true;
 for(const id of ['records','calls','marketStatus','marketCount','slate','stat','ledger','chart','metrics','notice','issue','readTime','sample','health','count'])$(id).replaceChildren();
 $('search').value='';$('code').value='';$('retry').hidden=true;
}
async function request(body){
 return fetch(endpoint,{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',
  headers:body?{'Content-Type':'application/json','X-Edge-Viewer':'1'}:{},body:body?JSON.stringify(body):undefined,
  signal:AbortSignal.timeout(15000)});
}
async function refresh(){
 if(loading)return;
 const current=epoch;
 loading=true;$('refresh').disabled=true;
 try{
  const r=await request();
  if(epoch!==current)return;
  if(r.status===401){lock();return;}
  if(!r.ok)throw Error();
  const next=await r.json();
  if(epoch!==current)return;
  if(!data)phase=next.rows.some(r=>r.phase==='pregame')?'pregame':'early';
  data=next;$('gate').hidden=true;$('board').hidden=false;$('logout').hidden=false;
  $('notice').textContent='';$('retry').hidden=true;render();
 }catch{
  if(epoch===current){
   $('notice').textContent=data?'Refresh failed. Showing the last successful update.':'Dashboard unavailable. Try again shortly.';
   $('retry').hidden=false;
  }
 }finally{loading=false;$('refresh').disabled=false;}
}
$('unlock').onsubmit=async e=>{
 e.preventDefault();const code=$('code').value.trim().toLowerCase();
 $('code').value='';$('issue').textContent='Checking code…';const btn=e.target.querySelector('button');btn.disabled=true;
 try{
  const r=await request({code});
  if(r.status===401){$('issue').textContent='This code is invalid, expired or already used.';return;}
  if(!r.ok)throw Error();
  $('issue').textContent='';$('gate').hidden=true;await refresh();
 }catch{$('issue').textContent='Unable to sign in. Please retry.';}finally{btn.disabled=false;}
};
$('logout').onclick=async()=>{
 lock();
 try{if(!(await request({action:'logout'})).ok)throw Error();}
 catch{$('notice').textContent='Sign-out could not be confirmed. Clear site data before sharing this device.';}
};
for(const id of ['early','pregame'])$(id).onclick=()=>{phase=id;limit=25;render();};
for(const id of ['strategy','period'])$(id).onchange=()=>{limit=25;render();};
$('search').oninput=$('result').onchange=()=>{limit=25;history();};
$('more').onclick=()=>{limit+=25;history();};
$('retry').onclick=$('refresh').onclick=refresh;
window.addEventListener('resize',()=>{if(data)draw(summarize(selected()).running);});
window.addEventListener('pageshow',e=>{if(e.persisted){lock();refresh();}});
setInterval(()=>{if(data&&!document.hidden)refresh();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&data)refresh();});


let market='spreads',shown=25;
const dayCT=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'});
const dayOf=r=>dayCT.format(new Date(r.tip));
function options(id,first,values){
 const el=$(id),prior=el.value;
 el.replaceChildren(new Option(first,''),...values.map(v=>new Option(v.replaceAll('_',' '),v)));
 if(values.includes(prior))el.value=prior;
}
function renderMarkets(){
 $('spreadBoard').hidden=market!=='spreads';
 $('marketBoard').hidden=market==='spreads';
 for(const id of ['spreads','totals','props'])$(id).setAttribute('aria-pressed',String(market===id));
 if(market==='spreads'||!data)return;
 const rows=(data.markets||[]).filter(r=>(r.market==='total')===(market==='totals'));
 options('slate','Last 30 days',[...new Set(rows.map(dayOf))].sort().reverse());
 options('stat','All stats',[...new Set(rows.map(r=>r.market))].sort());
 $('statFilter').hidden=market==='totals';
 const decision=$('decision').value,slate=$('slate').value,stat=$('stat').value;
 const query=$('keyword').value.trim().toLowerCase();
 const filtered=rows.filter(r=>(!slate||dayOf(r)===slate)&&(!stat||r.market===stat)&&
  (!decision||r.decision===decision)&&[r.player,r.game,r.market].join(' ').toLowerCase().includes(query));
 const tick=data.marketTick;
 $('marketStatus').textContent=(!tick?'Waiting for market collector':
  (Date.parse(data.asOf)-Date.parse(tick)>10*60000?'Collector delayed':'Checked')+' · '+date(tick)+' CT')+
  (market==='props'?' · Only recorded prop lines can be graded.':' · Forecast uses the first paired DraftKings total 5–60 minutes before tip.');
 $('records').replaceChildren();
 for(const d of decision?[decision]:['WATCH','AVOID','BUY',...(market==='totals'?['FORECAST']:[])]){
  const group=distinctCalls(filtered.filter(r=>r.decision===d));
  const n=g=>group.filter(r=>r.grade===g).length;
  const h=n('HIT'),m=n('MISS'),box=node('div');
  box.append(node('small',d),node('strong',h+' – '+m),
   node('span','Hits – misses · '+(h+m?(100*h/(h+m)).toFixed(1)+'%':'—')),
   node('p',n('PENDING')+' pending · '+n('PUSH')+' push · '+n('VOID')+' void'));
  $('records').append(box);
 }
 const matches=filtered.filter(r=>!$('outcome').value||r.grade===$('outcome').value);
 $('marketCount').textContent=matches.length+(matches.length===1?' call':' calls');
 $('calls').replaceChildren();
 for(const r of matches.slice(0,shown)){
  const card=node('article',null,'call');
  const label=(r.player||r.game||'Game')+' · '+r.side+' '+r.line+' '+r.market.replaceAll('_',' ');
  card.append(node('small',r.decision+' · '+r.source),node('b',r.grade,
   r.grade==='HIT'?'up':r.grade==='MISS'?'down':'waiting'),node('strong',label),
   node('b',r.actual==null?'—':'Final '+r.actual),
   node('p',[r.player&&r.game,date(r.tip)+' CT',book(r.book),r.price!=null&&fmt(r.price,0),
    r.projection!=null&&'Model '+r.projection,'Issued '+date(r.at)].filter(Boolean).join(' · ')));
  $('calls').append(card);
 }
 if(!matches.length)$('calls').append(node('p',rows.length?'No calls match these filters.':'No recorded lines in the last 30 days.','empty'));
 $('nextCalls').hidden=matches.length<=shown;
}
for(const id of ['spreads','totals','props'])$(id).onclick=()=>{
 market=id;shown=25;$('keyword').value=$('decision').value=$('stat').value=$('outcome').value='';
 renderMarkets();if(id==='spreads')render();
};
for(const id of ['keyword','decision','slate','stat','outcome'])$(id).oninput=()=>{shown=25;renderMarkets();};
$('nextCalls').onclick=()=>{shown+=25;renderMarkets();};
refresh();
