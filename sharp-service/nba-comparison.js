const byId=id=>document.getElementById(id);
const state=byId('nba-sync'),scores=byId('nba-scores'),select=byId('nba-split');
const titles={v3:'NBA V3 · 80% market',baseline:'Current history model',fair:'Market reference',blended:'50% market blend',adjusted:'Blend with shot volume',guarded:'Adjusted with risk filters'};
let report,busy=false;
function render(){
 scores.replaceChildren();
 const g=report?.groups.find(g=>g.market===select.value&&g.type===byId("nba-type").value);
 if(!g)return;
 const add=(tag,s)=>{const el=document.createElement(tag);el.textContent=s;scores.append(el);};
 const side=byId('nba-side').value;
 add('p',g.tracked+' V3 forecasts · '+g.pending+' pending · '+g.n+' finals across models');
 const [over,under,pass]=g.nextSides;
 if(g.pending)add('p','Pending V3 · '+over+' over · '+under+' under · '+pass+' pass');
 const summary=b=>b.picks?b.wins+'W '+(b.picks-b.wins)+'L · '+(100*b.wins/b.picks).toFixed(1)+'% hit · '+(100*b.roi).toFixed(1)+'% ROI':'No graded picks';
 for(const s of [...g.scores].sort((a,b)=>Number(b.model==='v3')-Number(a.model==='v3'))){
  const card=document.createElement('article');
  const line=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;card.append(el);};
  line('strong',titles[s.model]);
  if(s.brier!=null)line('p','Brier '+s.brier.toFixed(4)+' · '+s.n+' lines');
  if(s.model!=='fair'){
   if(side==='both'&&s.picks)line('p','Total · '+summary(s));
   for(const key of ['OVER','UNDER'])if(side==='both'||key===side)line('p',key+' · '+summary(s[key]));
  }else if(!s.n)line('p','Waiting for final scores');
  scores.append(card);
 }
}
async function sync(){
 if(document.hidden||busy)return;
 busy=true;
 try{
  const r=await fetch('/api/nbaprops?view=nba-comparison',{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error();
  report=await r.json();
  state.textContent=report.total?[report.total+' pairs',report.pending+' pending',report.graded+' graded',report.dnp+' DNP',report.alternates+' alternates','Last capture '+new Date(report.latest).toLocaleString(),Date.now()-Date.parse(report.latest)>86400000?'No new pairs in 24 hours':''].filter(Boolean).join(' · '):'No qualifying quotes recorded yet. Waiting for fresh lines and verified game logs.';
  render();
 }catch{state.textContent='Comparison unavailable. Check admin session or feed. Retrying automatically.';scores.replaceChildren();report=null;}
 finally{busy=false;}
}
byId('nba-mobile').onclick=event=>{
 const active=event.currentTarget.getAttribute('aria-pressed')!=='true';
 byId('nba-comparison').style.width=active?'390px':'';
 event.currentTarget.setAttribute('aria-pressed',String(active));
 event.currentTarget.textContent=active?'Restore full width':'Preview at 390 px';
 byId('nba-comparison').scrollIntoView();
};
byId('nba-side').onchange=byId('nba-type').onchange=select.onchange=render;
document.addEventListener('visibilitychange',sync);
setInterval(sync,60000);
sync();

function compareLeg(){
 const [before,after,chance]=[0,1,2].map(i=>byId('risk-'+i).valueAsNumber);
 const note=byId('risk-note');
 if(!(before>0&&after>before)){note.textContent='Enter a larger payout after adding the leg to compare.';return;}
 note.textContent='Break-even conditional chance '+(100*before/after).toFixed(2)+'%. ';
 if(chance>=0&&chance<=100)note.textContent+='Change in expected return if the other legs hit: $'+(after*chance/100-before).toFixed(2)+'. This does not establish a profitable ticket.';
}
for(const n of [0,1,2])byId('risk-'+n).addEventListener('input',compareLeg);
