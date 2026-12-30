const markets={passing_yards:'Passing yards',passing_touchdowns:'Passing TDs',rushing_yards:'Rushing yards',receiving_receptions:'Receptions'};
// Older snapshots did not include version. All of their rushing rows are V1.
const cohort=r=>r.market==='rushing_yards'&&r.version==='rushing-v2'?'rushing-v2':r.market;
const groups={...markets,rushing_yards:'Rushing yards · V1','rushing-v2':'Rushing yards · V2'};
const source='https://raw.githubusercontent.com/Ervinx55/sports-analytics-prediction-system/nfl-shadow-ledger/comparison.json';
const get=id=>document.getElementById('pc-'+id);
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
const when=d=>new Date(d).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' CT';
const excluded=r=>['VOID','NO STAT'].includes(r.status);
function node(tag,txt){
 const el=document.createElement(tag);el.textContent=txt;return el;
}
function metric(label,value){
 const box=node('div','');box.append(node('small',label),node('strong',value));return box;
}
function metrics(labels,values){
 const line=node('div','');line.className='pc-line';
 line.append(...labels.map((l,i)=>metric(l,values[i])));return line;
}
let snapshot,busy=false,limit=10;
function players(){
 const search=get('search').value.trim().toLowerCase(),status=get('status').value;
 const rows=filtered().filter(r=>(!status||(status==='excluded'?excluded(r):r.status===status))&&
  [r.playerName,r.team,r.gameId].join(' ').toLowerCase().includes(search));
 get('found').textContent='Showing '+Math.min(rows.length,limit)+' of '+rows.length+' forecasts';
 get('players').replaceChildren(...rows.slice(0,limit).map(r=>{
  const box=node('article',''),done=r.status==='GRADED';
  const [,week,away,home]=r.gameId.split('_');
  box.append(node('small','W'+Number(week)+' · '+away+' at '+home+' · '+r.status),
   node('h4',r.playerName+' · '+r.team),node('p',groups[cohort(r)]),
   metrics(['Current','Challenger','Actual'],[fmt(r.current),fmt(r.challenger),done?String(r.actual):'—']));
  if(done){
   const delta=Math.abs(r.current-r.actual)-Math.abs(r.challenger-r.actual);
   box.append(node('p',Math.abs(delta)<0.005?'Tie to two decimals':(delta>0?'Challenger':'Current')+' closer by '+fmt(Math.abs(delta))));
  }
  box.append(node('p','Locked '+when(r.recordedAt)+(done?' · Graded '+when(r.gradedAt):'')));
  return box;
 }));
 get('more').hidden=limit>=rows.length;
}
function filtered(){
 return snapshot.rows.filter(r=>(!get('week').value||String(r.week)===get('week').value)&&
  (!get('market').value||cohort(r)===get('market').value));
}
function render(){
 if(!snapshot)return;
 const rows=filtered(),graded=rows.filter(r=>r.status==='GRADED');
 get('counts').replaceChildren(metrics(['Forecasts','Pending','Graded'],[rows.length,rows.filter(r=>r.status==='PENDING').length,graded.length]),
  node('p',snapshot.season+' · '+new Set(rows.map(r=>r.gameId)).size+' games · '+rows.filter(excluded).length+' excluded'));
 get('markets').replaceChildren(...Object.entries(groups).filter(([m])=>!get('market').value||get('market').value===m).map(([m,label])=>{
  const sample=graded.filter(r=>cohort(r)===m);
  const avg=fn=>sample.length?sample.reduce((sum,r)=>sum+fn(r),0)/sample.length:null;
  const a=avg(r=>Math.abs(r.current-r.actual)),b=avg(r=>Math.abs(r.challenger-r.actual));
  const box=node('article','');
  box.append(node('h4',label),node('p',sample.length+' graded of '+rows.filter(r=>cohort(r)===m).length),
   metrics(['Current MAE','New MAE','New bias'],[fmt(a),fmt(b),fmt(avg(r=>r.challenger-r.actual))]),
   node('small',!sample.length?'Awaiting final stats':fmt(a)===fmt(b)?'Even to two decimals':(a>b?'Challenger':'Current')+' has lower error'));
  if(m==='rushing-v2'){
   const count=rows.filter(r=>cohort(r)===m).length;
   if(!count)box.append(node('p','New rushing forecasts use V2. No V2 forecasts in this view yet.'));
   if(sample.length){
    const low=sample.filter(r=>r.challenger<r.actual).length;
    box.append(node('p','Projected below actual yards in '+low+' of '+sample.length+' results. Current bias '+fmt(avg(r=>r.current-r.actual))+' yd.'));
   }
   box.append(node('small','Bias measures yards projected minus yards recorded. It does not measure sportsbook UNDER wins.'));
  }
  return box;
 }));
 players();
}
function valid(data){
 const keys=new Set();
 return Number.isInteger(data?.season)&&Date.parse(data.updatedAt)<=Date.now()+300000&&Array.isArray(data.rows)&&
  data.rows.every(r=>{
   const key=[r.gameId,r.id,r.team,r.market].join('|');
   if(keys.has(key))return false;
   keys.add(key);
   return r.id&&r.team&&r.playerName&&typeof r.gameId==='string'&&Number.isInteger(r.week)&&
    Object.hasOwn(markets,r.market)&&Number.isFinite(r.current)&&Number.isFinite(r.challenger)&&
    Number.isFinite(Date.parse(r.recordedAt))&&(excluded(r)||r.status==='PENDING'||
    (r.status==='GRADED'&&Number.isFinite(r.actual)&&Number.isFinite(Date.parse(r.gradedAt))));
  });
}
async function sync(){
 if(busy)return;
 busy=get('refresh').disabled=true;
 const status=get('sync');
 try{
  const res=await fetch(source,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error();
  const data=await res.json();
  if(!valid(data)||snapshot&&Date.parse(data.updatedAt)<Date.parse(snapshot.updatedAt))throw Error();
  if(data.updatedAt!==snapshot?.updatedAt){
   const week=get('week'),old=week.value;
   const weeks=[...new Set(data.rows.map(r=>r.week))].sort((a,b)=>b-a);
   week.replaceChildren(new Option('All weeks',''),...weeks.map(n=>new Option('Week '+n,String(n))));
   if(weeks.includes(Number(old)))week.value=old;
   data.rows.sort((a,b)=>b.week-a.week||a.playerName.localeCompare(b.playerName));
   snapshot=data;render();get('data').hidden=false;
  }
  const stale=Date.now()-Date.parse(data.updatedAt)>18*3600000;
  status.dataset.warn=String(stale);
  status.textContent=(stale?'Delayed · ':'Synced · ')+'Last grading run '+when(data.updatedAt);
 }catch{
  status.dataset.warn='true';
  status.textContent=snapshot?'Sync failed · Showing saved results from '+when(snapshot.updatedAt):'Tracker unavailable · Retry with Refresh';
 }finally{busy=get('refresh').disabled=false;}
}
for(const [k,v] of Object.entries(groups))get('market').add(new Option(v,k));
for(const id of ['week','market','status','search'])get(id).addEventListener('input',()=>{limit=10;render();});
get('more').onclick=()=>{limit+=10;players();};
get('refresh').onclick=sync;
function openTracker(){if(location.hash==='#nfl-comparison')get('details').open=true;}
window.addEventListener('hashchange',openTracker);
openTracker();
sync();
setInterval(()=>{if(!document.hidden)sync();},300000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
