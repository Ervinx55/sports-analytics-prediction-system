import {availableMeetings} from './matchup-evidence.js';
import {appendGameMatchup} from './game-card-view.js';
import {appendSummaryPortrait} from './player-portraits.js';
// Read-only preview. Reuse the Games quote and forecast contracts. No pick publication.
import {createReturnMonitor,statusFor,adjustedReturn} from './return-monitor.js';
import {playContext} from './play-context.js';
import {reconcileStart,supplementalEstimate} from './research-estimates.js';
import {createResearchLoader} from './research-loader.js';
import {refreshResearchRow,latestResearchObservations} from './research-data.js';
import {nbaForecastSnapshot} from './nba-forecast-view.js';
import {projectGame} from './nba-tempo-view.js';
import {reportCache} from './nba-manual.js';
import {withGameEstimate,nbaGameHold} from './nba-game-lines.js';
import {nflGameResearch} from './nfl-game-research.js';
import {bookLabel} from './book-catalog.js';
import {researchMarketLabel} from './research-scope.js';

const cache=new Map(),monitors=new Map(),loaders=new Map();
// Keep each loader alive so quota holds, retry backoff and quote age survive Board polls.
async function quotes(sport,kind){
 const key=sport+kind;
 let loader=loaders.get(key);
 if(!loader){
  loader=createResearchLoader();
  loaders.set(key,loader);
  await loader.load(sport,kind);
 }else await loader.refreshDue();
 return loader.state;
}
async function readProps(sport,scheduleRequest){
 if(!monitors.has(sport))monitors.set(sport,createReturnMonitor({onChange:()=>{}}));
 const monitor=monitors.get(sport);
 const [state,,schedule]=await Promise.all([
  quotes(sport,'props'),monitor.check(sport),
  scheduleRequest
 ]);
 return {state,schedule,monitor};
}
async function read(sport,scheduleRequest){
 const nba=sport==='NBA';
 const [state,snapshot,report,schedule]=await Promise.all([
  quotes(sport,'games'),
  nba?fetch('/api/dashboard?nbaForecast=1&tempo=1',{cache:'no-store',signal:AbortSignal.timeout(25000)}).then(r=>r.ok?r.json():null).catch(()=>null):null,
  nba?reportCache()():null,
  scheduleRequest
 ]);
 const games=nbaForecastSnapshot(snapshot).rows.map(g=>projectGame(g,snapshot.boxes,report,Date.now()));
 return {games,state,schedule};
}

export function rankEdges({state,games,schedule,monitor},sport,now=Date.now()){
 const rows=[];
 for(const quote of latestResearchObservations(state.rows,now)){
  const base=reconcileStart(refreshResearchRow(quote,now),schedule,now);
  if(!eligible(base,now))continue;
  const game=base.kind==='games';
  let r;
  if(game&&sport==='NBA')r=withGameEstimate(base,games);
  else if(game){
   const forecast=nflGameResearch(base,state.nflSnapshot);
   r={...base,model:forecast.probability,reason:forecast.reason,nflForecast:forecast};
  }else{
   if(base.matchupIdentityStatus==='CONFLICT'||base.weatherRisk?.hold||['OUT','DOUBTFUL','QUESTIONABLE','SOURCE_CONFLICT'].includes(base.propReadiness?.availability?.status))continue;
   r=adjustedReturn(supplementalEstimate(base,schedule,now),statusFor(base,monitor?.index,now),now);
  }
  rows.push(r);
 }
 return rankCurrent(rows,now);
}

function eligible(base,now){
 return !base.scheduleConflict&&base.period==='game'&&base.lineType==='MAIN'&&base.freshness==='CURRENT'&&
  base.available&&!base.quoteConflict&&base.eventID&&Date.parse(base.startsAt)>now&&
  base.priceCheck?.status==='COMPARABLE'&&Number.isFinite(base.market)&&Number.isFinite(base.odds);
}

// Games already has enriched, filtered rows. Never request a second feed here.
export function rankGamePicks(rows,reviews=[],now=Date.now()){
 return rankCurrent(rows.filter(r=>r.kind==='games'&&eligible(r,now)&&!r.historyOnly&&
  !reviews.some(p=>!p.historyOnly&&p.eventId===r.eventID&&p.marketType===r.marketType)),now);
}

function rankCurrent(rows,now){
 const unique=new Map();
 for(const r of rows){
  const game=r.kind==='games';
  if(nbaGameHold(r,now))continue;
  if(!Number.isFinite(r.model)||r.model>1||r.model<=r.market||r.nflForecast?.historyOnly||
     (r.historyMatch?.season&&!r.returnLabel))continue;
  const key=JSON.stringify([r.eventID,game?null:r.playerID||r.player]);
  const gap=r.model-r.market;
  if(gap>(unique.get(key)?.gap??0))unique.set(key,{r,gap});
 }
 return [...unique.values()].sort((a,b)=>b.gap-a.gap||Date.parse(a.r.startsAt)-Date.parse(b.r.startsAt));
}

function nextCheck(r){
 const times=[r.updatedAt,r.generatedAt,r.oppositeUpdatedAt,...(r.outcomeQuotes||[]).map(q=>q.updatedAt)];
 const expiry=times.map(Date.parse).filter(Number.isFinite).map(t=>t+300001);
 return Math.min(Date.parse(r.startsAt),r.availability?.expiresAt??Infinity,...expiry);
}
const pct=x=>(100*x).toFixed(1)+'%';
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'short',hour:'numeric',minute:'2-digit'});
export function card(parent,{r,gap},rank){
 const link=document.createElement('a');
 link.className='board-edge';
 const game=r.kind==='games',kind=game?'games':'props';
 link.href='/research.html?'+new URLSearchParams({kind,sport:r.sport,sort:'gap',event:r.eventID,quote:r.id});
 const add=(tag,value,cls)=>{
  const el=document.createElement(tag);el.textContent=value;el.className=cls;link.append(el);
 };
 const side=['HOME','AWAY'].includes(r.side)?(r.side==='HOME'?r.home:r.away):r.side;
 const line=r.marketType==='spread'&&r.line>0?'+'+r.line:r.line;
 add('small','#'+rank+' · '+(game?'Game':'Player prop')+' · '+clock.format(Date.parse(r.startsAt))+' CT','play-kicker');
 appendGameMatchup(link,{sport:r.sport,away:r.away,home:r.home,separator:'at',compact:true,tag:'span'});
 if(!game)appendSummaryPortrait(link,r.playerID,r);
 add('strong',[game?null:r.player,side,line,researchMarketLabel(r.marketType)].filter(x=>x!=null).join(' '),'play-name');
 add('small',bookLabel(r.book)+' '+(r.odds>0?'+':'')+r.odds,'play-price');
 add('span','Model '+pct(r.model)+' · No-vig market '+pct(r.market)+' · Edge +'+(gap*100).toFixed(1)+' pp','play-metrics');
 const meetings=availableMeetings(r);
 if(meetings)add('span',meetings,'play-why');
 const {why,risk}=playContext(r);
 add('span','Why · '+why,'play-why');
 add('span','Main risk · '+risk,'play-risk');
 add('small','View analysis and prices →','play-link');
 parent.append(link);
}

export async function showEdges(target,sport,reviews=[]){
 const now=Date.now();
 let entry=cache.get(sport);
 if(!entry||now>=entry.until){
  const scheduleRequest=fetch('/api/dashboard?recentScores='+sport+'&scheduleOnly=1',{cache:'no-store',signal:AbortSignal.timeout(10000)})
    .then(r=>r.ok?r.json():null).catch(()=>null);
  entry={until:now+55000,props:readProps(sport,scheduleRequest),games:read(sport,scheduleRequest)};
  cache.set(sport,entry);
 }
 const ready=new Map();
 let expiry;
 function draw(){
  clearTimeout(expiry);
  if(!target.isConnected)return;
  const ranked=[...ready.values()].flatMap(data=>data?rankEdges(data,sport):[])
   .filter(({r})=>!reviews.some(p=>!p.historyOnly&&p.eventId===r.eventID&&p.marketType===r.marketType&&
    (r.kind==='games'||p.playerId===r.playerID||p.playerName===r.player)))
   .sort((a,b)=>b.gap-a.gap).slice(0,5);
  if(ranked.length){
   const deadline=Math.min(...ranked.map(({r})=>nextCheck(r)));
   expiry=setTimeout(draw,Math.max(100,Math.min(30000,deadline-Date.now())));
  }
  const forecasts=ready.get('games')?.games;
  const allAvoid=sport==='NBA'&&forecasts?.length>0&&forecasts.every(g=>g.decision==='AVOID');
  const signature=JSON.stringify([ready.size,allAvoid,ranked.map(({r,gap})=>[r.id,r.odds,gap,r.reason,r.liveStatus])]);
  if(target.dataset.rendered===signature)return;
  target.dataset.rendered=signature;
  target.replaceChildren();
  const heading=document.createElement('h3');
  heading.textContent='Top research edges';
  const note=document.createElement('p');
  note.textContent='Experimental · No BUY approval. Ranked by model minus market in percentage points. One line per player or game.';
  target.append(heading,note);
  for(const [i,pick] of ranked.entries())card(target,pick,i+1);
  const status=document.createElement('small');
  const messages=[];
  if(allAvoid)messages.push('All NBA game forecasts are marked AVOID. Game prices remain available in Games.');
  for(const kind of ['props','games']){
   if(!ready.has(kind))messages.push('Checking '+kind+'…');
   else if(ready.get(kind)?.state.limited||ready.get(kind)?.state.quota)messages.push('Provider limit reached for '+kind+'. Automatic retry scheduled.');
   else if(ready.get(kind)?.state.status!=='ready')messages.push('Could not load '+kind+'.');
   else if(ready.get(kind).state.coverage?.eventsComplete===false)messages.push('Limited '+kind+' coverage.');
  }
  if(!ranked.length&&ready.size===2){
   const feeds=[...ready.values()].map(v=>v?.state);
   if(feeds.every(s=>s?.status==='ready'))messages.push(feeds.some(s=>s.rows.length)?
    'No positive gaps passed the ranking checks.':'No upcoming quotes returned for this window.');
   else messages.push('Coverage incomplete. Missing prices do not mean there are no plays.');
  }
  status.textContent=messages.join(' ');
  target.append(status);
 }
 await Promise.all(['props','games'].map(async kind=>{
  const data=await entry[kind].catch(()=>null);
  ready.set(kind,data);
  draw();
 }));
}
