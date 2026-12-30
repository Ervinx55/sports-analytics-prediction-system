import {teamScoringHtml} from './team-scoring-view.js';
import {getTeamIdentity} from './team-identity.js';

const panel=document.getElementById('scoring-preview');
const cards=document.getElementById('cards');
const kind=document.getElementById('kind');
const search=document.getElementById('search');
const game=document.getElementById('game');
// A provider can return an empty market notice before or after the schedule.
// Only replace the history once real scoring cards are available.
function showHistory(){
 panel.hidden=kind.value!=='teams'||Boolean(game.value||search.value.trim()||cards.querySelector('.team-scoring'));
}
async function preview(){

 try{
  const response=await fetch('/api/nflmodel?view=scoring',{signal:AbortSignal.timeout(10000)});
  if(!response.ok)return;
  const data=await response.json();
  if(!Array.isArray(data.games))return;
  const title=document.createElement('h2');
  title.textContent='Team scoring · upcoming games';
  const grid=document.createElement('div');
  grid.className='cards';
  for(const {context,startsAt} of data.games){
   if(!(Date.parse(startsAt)>Date.now())||context?.purpose!=='EXPLANATION_ONLY')continue;
   for(const side of [context.away,context.home])side.teamName=getTeamIdentity('NFL',side.teamId).name||side.teamId;
   const item=document.createElement('article');
   item.className='card';
   const heading=document.createElement('h3');
   heading.textContent=context.away.teamName+' at '+context.home.teamName;
   item.append(heading);
   item.insertAdjacentHTML('beforeend',teamScoringHtml(context));
   grid.append(item);
  }
  if(!grid.childElementCount)return;
  panel.replaceChildren(title,grid);
  new MutationObserver(showHistory).observe(cards,{childList:true});
  kind.addEventListener('change',showHistory);
  game.addEventListener('change',showHistory);
  search.addEventListener('input',showHistory);
  showHistory();
 }catch{/* The full model request runs independently. */}
}
preview();
