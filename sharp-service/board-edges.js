// Read-only preview. Reuse the Games quote and forecast contracts. No pick publication.
import {reconcileStart} from './research-estimates.js';
import {createResearchLoader} from './research-loader.js';
import {refreshResearchRow,latestResearchObservations} from './research-data.js';
import {nbaForecastSnapshot} from './nba-forecast-view.js';
import {projectGame} from './nba-tempo-view.js';
import {reportCache} from './nba-manual.js';
import {withGameEstimate} from './nba-game-lines.js';
import {nflGameResearch} from './nfl-game-research.js';
import {bookLabel} from './book-catalog.js';
import {researchMarketLabel} from './research-scope.js';

const cache=new Map();
async function read(sport){
 const loader=createResearchLoader();
 const nba=sport==='NBA';
 const [,snapshot,report,schedule]=await Promise.all([
  loader.load(sport,'games'),
  nba?fetch('/api/dashboard?nbaForecast=1&tempo=1',{cache:'no-store',signal:AbortSignal.timeout(25000)}).then(r=>r.ok?r.json():null):null,
  nba?reportCache()():null,
  fetch('/api/dashboard?recentScores='+sport+'&scheduleOnly=1',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).catch(()=>null)
 ]);
 const games=nbaForecastSnapshot(snapshot).rows.map(g=>projectGame(g,snapshot.boxes,report,Date.now()));
 return {games,state:loader.state,schedule};
}

export async function showEdges(target,sport){
 const now=Date.now();
 let entry=cache.get(sport);
 if(!entry||now>=entry.until){
  entry={until:now+180000,data:read(sport)};
  cache.set(sport,entry);
 }
 const {state,games,schedule}=await entry.data;
 if(!target.isConnected)return;
 const byEvent=new Map();
 for(const quote of latestResearchObservations(state.rows)){
  const r=reconcileStart(refreshResearchRow(quote),schedule);
  if(r.scheduleConflict)continue;
  if(r.period!=='game'||r.freshness!=='CURRENT'||!r.available||r.quoteConflict||
     !(Date.parse(r.startsAt)>Date.now())||!r.eventID||r.priceCheck?.status!=='COMPARABLE')continue;
  const model=sport==='NBA'?withGameEstimate(r,games).model:nflGameResearch(r,state.nflSnapshot).probability;
  if(!Number.isFinite(model)||!Number.isFinite(r.market)||model<=r.market)continue;
  const gap=model-r.market;
  if(gap>(byEvent.get(r.eventID)?.gap??0))byEvent.set(r.eventID,{r,model,gap});
 }
 const best=[...byEvent.values()].sort((a,b)=>b.gap-a.gap).slice(0,3);
 if(!best.length){target.remove();return;}
 target.textContent='Largest game edges · Research only';
 const pct=x=>(100*x).toFixed(1)+'%';
 for(const {r,model,gap} of best){
  const link=document.createElement('a');
  link.className='board-edge';
  link.href='/research.html?'+new URLSearchParams({kind:'games',sport,sort:'gap',event:r.eventID});
  const side=['HOME','AWAY'].includes(r.side)?r.player:r.side;
  const title=document.createElement('strong');
  title.textContent=[r.away+' at '+r.home,researchMarketLabel(r.marketType),side,r.line,bookLabel(r.book)].filter(x=>x!=null).join(' · ');
  const metrics=document.createElement('span');
  metrics.textContent='Model '+pct(model)+' · No-vig market '+pct(r.market)+' · Edge +'+(gap*100).toFixed(1)+' pp';
  link.append(title,metrics);target.append(link);
 }
}
