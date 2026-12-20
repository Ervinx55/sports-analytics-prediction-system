import {reportCache} from './nba-manual.js';
import {appendTempo} from './nba-tempo-view.js';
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
 let snapshot=null,lastKey=null,report=null;
 const readReport=reportCache(request,clock);
 const add=(parent,tag,text,className='')=>{
  const node=document.createElement(tag);node.textContent=text;node.className=className;parent.append(node);return node;
 };
 function render(){
  if(!snapshot)return;
  const {state,rows}=nbaForecastSnapshot(snapshot,clock());
  const key=JSON.stringify([state,rows.map(r=>r.eventId),report&&clock()-Date.parse(report.publishedAt)>5400000]);
  if(lastKey===key)return;
  lastKey=key;
  onChange(snapshot);
  list.replaceChildren();
  if(state==='expired'){status.textContent='Forecast expired. Snapshot: '+formatCentralTime(snapshot.generatedAt)+'. Select Refresh forecasts for a new estimate.';return;}
  if(state!=='fresh'){status.textContent=state==='no-games'?'No eligible upcoming games remain in this snapshot.':'Forecast unavailable: the required scoreboard coverage or research checks did not pass.';return;}
  status.textContent=rows.length+' upcoming game'+(rows.length===1?'':'s')+' · Snapshot: '+formatCentralTime(snapshot.generatedAt);
  for(const row of rows){
   const away=getTeamIdentity('NBA',row.away).name,home=getTeamIdentity('NBA',row.home).name;
   const article=add(list,'article','','card');
   add(article,'h3',away+' @ '+home);
   const margin=Math.abs(row.projectedHomeMargin);
   add(article,'p',margin<0.5?'Projected margin: near even':'Projected margin: '+(row.projectedHomeMargin>0?home:away)+' by '+margin.toFixed(1));
   const spread=-row.projectedHomeMargin;
   add(article,'p','Model spread · '+row.home+' '+(spread>0?'+':'')+spread.toFixed(1));
   if([row.projectedTotal,row.projectedHomePoints,row.projectedAwayPoints].every(Number.isFinite)){
    add(article,'strong','Model total · '+row.projectedTotal.toFixed(1));
    if(Number.isFinite(row.totalShadow?.projectedTotal)){
     add(article,'p','Research total · '+row.totalShadow.projectedTotal.toFixed(1)+
      ' (85% DraftKings line, 15% team model). Tracking only.');
    }
    add(article,'p',row.away+' '+row.projectedAwayPoints.toFixed(1)+' · '+row.home+' '+row.projectedHomePoints.toFixed(1));
   }else add(article,'p','Total unavailable · insufficient scoring history');
   if(tempo)appendTempo(article,row,add,snapshot.boxes||[],report,clock());
   if(row.totalModelVersion)appendLineInputs(article,row,add,clock);
   add(article,'p','Tipoff: '+formatCentralTime(row.startsAt),'muted');
  }
 }
 button.addEventListener('click',async()=>{
  if(button.disabled)return;
  snapshot=null;lastKey=null;onChange(null);list.replaceChildren();button.disabled=true;status.textContent='Loading independent forecasts…';
  try{
   const pending=tempo?readReport():null;
   const response=await request('/api/edge-vnext?mode=nba&live=1'+(tempo?'&tempo=1':''),{cache:'no-store',signal:AbortSignal.timeout(25000)});
   if(!response.ok)throw new Error('Forecast request failed');
   const data=await response.json();report=await pending;snapshot=data??{};render();
  }catch{status.textContent='Could not load NBA forecasts. Select Refresh forecasts to retry.';}
  finally{button.disabled=false;}
 });
 interval(render,30_000);
}

if(typeof document!=='undefined'){
 const [button,list,status]=['nba-forecast-refresh','nba-forecast-games','nba-forecast-status'].map(id=>document.getElementById(id));
 if(button&&list&&status)mountNbaForecast({button,list,status,document,tempo:true});
}
