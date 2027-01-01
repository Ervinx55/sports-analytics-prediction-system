import {availableMeetings} from './matchup-evidence.js';
import {reportCache} from './nba-manual.js';
import {appendTempo,projectGame} from './nba-tempo-view.js';
import {appendLineInputs} from './nba-game-lines.js';
import {getTeamIdentity} from './team-identity.js';
import {formatCentralTime} from './ui-format.js';

const MAX_AGE_MS=10*60_000;
const validTime=raw=>typeof raw==='string'?Date.parse(raw):NaN;
export function nbaForecastSnapshot(data,now=Date.now()){
 const asOf=validTime(data?.generatedAt),coverage=data?.scoreboardCoverage;
 const empty=state=>({state,rows:[],asOf});
 if(data?.status!=='RESEARCH_SHADOW'||data.historyComplete!==true||
  data.productionEligible!==false||data.automaticBuyEnabled!==false||
  coverage?.upcomingAvailable!==true||!Number.isInteger(coverage.daysRequested)||coverage.daysRequested<1||
  coverage.daysAvailable!==coverage.daysRequested||!Number.isFinite(asOf)||asOf>now||!Array.isArray(data?.rows))return empty('unavailable');
 const seen=new Set(),rows=data.rows.filter(row=>{
  const start=validTime(row?.startsAt);
  if(!row||!Number.isFinite(start)||start<=now||typeof row.eventId!=='string'||!row.eventId||
   seen.has(row.eventId)||!row.home||!row.away||row.home===row.away||
   row.modelOrigin!=='INDEPENDENT_UNCALIBRATED_NBA_MARGIN_BASELINE'||row.calibrationState!=='NOT_VALIDATED'||
   !Number.isFinite(row.projectedHomeMargin))return false;
  seen.add(row.eventId);return true;
 });
 if(!rows.length)return empty('no-games');
 if(now-asOf>MAX_AGE_MS)return empty('expired');
 return {state:'fresh',asOf,rows};
}

export function mountNbaForecast({list,status,button,document,request=fetch,clock=Date.now,interval=setInterval,onChange=()=>{},tempo=false}){
 let snapshot=null,lastKey=null,report=null,auto=false,nextFetch=0,checking=false;
 const readReport=reportCache(request,clock);
 const add=(parent,tag,text,className='')=>{
  const node=document.createElement(tag);node.textContent=text;node.className=className;parent.append(node);return node;
 };
 function render(){
  if(!snapshot)return;
  const now=clock();
  const {state,rows:base}=nbaForecastSnapshot(snapshot,now);
  const key=JSON.stringify([state,base.map(r=>r.eventId),report?.sha256,report?.publishedAt,report?.retrievedAt,now-Date.parse(report?.publishedAt)>5400000,now-Date.parse(report?.retrievedAt)>600000]);
  if(lastKey===key)return;
  lastKey=key;
  const rows=auto?base.map(row=>projectGame(row,snapshot.boxes,report,now)):base;
  onChange(state==='fresh'?{...snapshot,rows}:snapshot);
  list.replaceChildren();
  if(state==='expired'){status.textContent='Forecast expired. Snapshot: '+formatCentralTime(snapshot.generatedAt)+'. Select Refresh forecasts for a new estimate.';return;}
  if(state!=='fresh'){status.textContent=state==='no-games'?'No eligible upcoming games remain in this snapshot.':'Forecast unavailable: the required scoreboard coverage or research checks did not pass.';return;}
  status.textContent=rows.length+' upcoming game'+(rows.length===1?'':'s')+' · Snapshot: '+formatCentralTime(snapshot.generatedAt);
  for(const row of rows){
   const away=getTeamIdentity('NBA',row.away).name,home=getTeamIdentity('NBA',row.home).name;
   const article=add(list,'article','','card');
   add(article,'h3',away+' @ '+home);
   const meetings=availableMeetings(row,now,'NBA');
   if(meetings)add(article,'p',meetings,'matchup-usage');
   const margin=Math.abs(row.projectedHomeMargin);
   add(article,'p',margin<0.5?'Projected margin: near even':'Projected margin: '+(row.projectedHomeMargin>0?home:away)+' by '+margin.toFixed(1));
   const spread=-row.projectedHomeMargin;
   add(article,'p','Model spread · '+row.home+' '+(spread>0?'+':'')+spread.toFixed(1));
   if([row.projectedTotal,row.projectedHomePoints,row.projectedAwayPoints].every(Number.isFinite)){
    add(article,'strong','Model total · '+row.projectedTotal.toFixed(1));
    add(article,'p',row.away+' '+row.projectedAwayPoints.toFixed(1)+' · '+row.home+' '+row.projectedHomePoints.toFixed(1));
   }else add(article,'p','Total unavailable · insufficient scoring history');
   if(auto)add(article,'p',row.rotationNote,'muted');
   if(row.rotationModel)appendTempo(article,row,add,snapshot.boxes||[],report,clock());
   if(row.totalModelVersion)appendLineInputs(article,row,add,clock);
   add(article,'p','Tipoff: '+formatCentralTime(row.startsAt),'muted');
  }
 }
 async function refresh(includeTempo=tempo,background=false){
  if(button.disabled)return;
  auto=includeTempo;
  button.disabled=true;
  if(!background){
   snapshot=null;lastKey=null;onChange(null);list.replaceChildren();status.textContent='Loading independent forecasts…';
  }
  try{
   const pending=includeTempo?readReport():null;
   const response=await request('/api/dashboard?nbaForecast=1'+(includeTempo?'&tempo=1':''),{cache:'no-store',signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw new Error('Forecast request failed');
   const data=await response.json();report=await pending;snapshot=data??{};lastKey=null;render();
  }catch{
   if(background&&nbaForecastSnapshot(snapshot,clock()).state==='fresh'){render();return;}
   snapshot=null;list.replaceChildren();status.textContent='Could not load NBA forecasts. Select Refresh forecasts to retry.';onChange(null);}
  finally{button.disabled=false;nextFetch=clock()+180000;}
 }
 button.addEventListener('click',()=>refresh());
 interval(async()=>{
  render();
  if(!auto||button.disabled||checking||document.hidden||list.closest?.('[hidden]'))return;
  if(clock()>=nextFetch)return refresh(true,true);
  if(!snapshot)return;
  checking=true;
  const prior=snapshot;
  try{
   const latest=await readReport();
   if(snapshot===prior&&!button.disabled){report=latest;render();}
  }finally{checking=false;}
 },30_000);
 return refresh;
}

if(typeof document!=='undefined'){
 const [button,list,status]=['nba-forecast-refresh','nba-forecast-games','nba-forecast-status'].map(id=>document.getElementById(id));
 if(button&&list&&status)mountNbaForecast({button,list,status,document,tempo:true});
}
