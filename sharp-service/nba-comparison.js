const byId=id=>document.getElementById(id);
const state=byId('nba-sync'),scores=byId('nba-scores'),select=byId('nba-split');
const titles={baseline:'Current history model',fair:'Market reference',blended:'50% market blend',adjusted:'Blend with shot volume',guarded:'Adjusted with risk filters'};
let report,busy=false;
function render(){
 scores.replaceChildren();
 const g=report?.groups.find(g=>g.market===select.value&&g.type===byId("nba-type").value);
 if(!g)return;
 const add=(tag,s)=>{const el=document.createElement(tag);el.textContent=s;scores.append(el);};
 add('p',g.n+' graded '+g.type.toLowerCase()+' lines · '+select.value);
 if(!g.n)return;
 for(const s of g.scores){
  add('strong',titles[s.model]);
  add('p',[s.brier==null?'Filtered picks only':'Brier '+s.brier.toFixed(4),s.picks?s.wins+'/'+s.picks+' wins · '+(100*s.roi).toFixed(1)+'% ROI':'No simulated picks'].join(' · '));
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
byId('nba-type').onchange=select.onchange=render;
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
