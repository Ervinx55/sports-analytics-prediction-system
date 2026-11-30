// Offline retrospective development pilot; not a forecasting or wagering route.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const groupBy=(values,key)=>{const groups=new Map();for(const value of values){const k=key(value);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(value);}return groups;};
const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : null;
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const priorDates = 5;
const wideGap = 6;
const minimumFitGames = 5;
function validate(games){
 if(!Array.isArray(games)||games.length>20000)throw Error('Invalid game list');
 const ids=new Set(), matches=new Set(), active=new Set();
 for(const g of games){
  if(!g?.id||typeof g.id!=='string'||!date(g.date)||!g.home?.id||!g.away?.id||g.home.id===g.away.id)throw Error('Invalid game');
  const k=JSON.stringify([g.date,...[g.home.id,g.away.id].sort()]);
  if(ids.has(g.id)||matches.has(k))throw Error('Duplicate game');
  ids.add(g.id);matches.add(k);
  for(const team of [g.home,g.away]){
   const k=JSON.stringify([g.date,team.id]);
   if(active.has(k))throw Error('Duplicate team date');
   active.add(k);
   if(!Number.isSafeInteger(team.points)||team.points<1||!Array.isArray(team.players))throw Error('Invalid team data');
   const players=new Set();
   for(const p of team.players){
    if(typeof p.id!=='string'||!p.id||players.has(p.id))throw Error('Invalid player identity');
    if(!Number.isFinite(p.minutes)||p.minutes<0||p.minutes>70)throw Error('Invalid minutes');
    players.add(p.id);
   }
  }
 }
}

export function buildRows(games){
 validate(games);
 const dates=groupBy([...games].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)),g=>g.date);
 const teamHistory=new Map(), playerHistory=new Map(), out=[];
 for(const group of dates.values()){
  for(const g of group){
   const h=teamHistory.get(g.home.id)??[],a=teamHistory.get(g.away.id)??[];
   if(h.length<priorDates||a.length<priorDates)continue;
   // Raw scores from preceding dates only, shrink each capped trailing mean
   // toward zero. This is not a book spread or a calibrated margin.
   const rating=v=>v.reduce((s,x)=>s+x,0)/(v.length+5);
   const gap=Math.abs(rating(h)-rating(a));
   for(const side of ['home','away']){
    const team=g[side];
    for(const p of team.players){
     if(p.minutes<=0)continue;
     const prev=playerHistory.get(JSON.stringify([team.id,p.id]))??[];
     if(prev.length<priorDates)continue;
     const baseline=mean(prev);
     if(baseline<24)continue; // focus on regular rotation, inferred from past only
     out.push({game:g.id,date:g.date,player:p.id,team:team.id,gap,wide:gap>=wideGap,baseline,actual:p.minutes});
    }
   }
  }
  // No same-date score or played minutes can enter another forecast.
  for(const g of group){
   for(const [team,other] of [[g.home,g.away],[g.away,g.home]]){
    const prior=teamHistory.get(team.id)??[];
    teamHistory.set(team.id,[...prior,Math.max(-25,Math.min(25,team.points-other.points))].slice(-10));
    for(const p of team.players)if(p.minutes>0){
     const k=JSON.stringify([team.id,p.id]), played=playerHistory.get(k)??[];
     playerHistory.set(k,[...played,p.minutes].slice(-priorDates));
    }
   }
  }
 }
 return out;
}
const byGame=(rows,fn)=>mean([...groupBy(rows,r=>r.game).values()].map(group=>mean(group.map(fn))));
function describe(rows,delta){
 const candidate=r=>r.baseline+(r.wide?delta:0);
 return {games:new Set(rows.map(r=>r.game)).size,playerGames:rows.length,
  baselineMAE:byGame(rows,r=>Math.abs(r.baseline-r.actual)),
  candidateMAE:byGame(rows,r=>Math.abs(candidate(r)-r.actual)),
  baselineOverprojectionBy4Rate:byGame(rows,r=>Number(r.baseline-r.actual>=4)),
  candidateOverprojectionBy4Rate:byGame(rows,r=>Number(candidate(r)-r.actual>=4))};
}
export function rotationRiskPilot({games,trainingThrough}){
 if(!date(trainingThrough))throw Error('Invalid training cutoff');
 const rows=buildRows(games);
 const train=rows.filter(r=>r.date<=trainingThrough);
 const validation=rows.filter(r=>r.date>trainingThrough);
 const wide=train.filter(r=>r.wide), narrow=train.filter(r=>!r.wide);
 const wideGames=new Set(wide.map(r=>r.game)).size,narrowGames=new Set(narrow.map(r=>r.game)).size;
 const contrast=wideGames>=minimumFitGames&&narrowGames>=minimumFitGames?
  byGame(wide,r=>r.actual-r.baseline)-byGame(narrow,r=>r.actual-r.baseline):null;
 const delta=contrast===null?null:Math.max(-4,Math.min(0,contrast*wideGames/(wideGames+30)));
 return {contract:'nba-rotation-risk-development-v1',productionEligible:false,trainingThrough,
  assumptions:{priorPlayerAppearances:5,minPriorMeanMinutes:24,wideRatingGap:wideGap,
   rating:'up to 10 earlier-date final score margins, capped at +/-25 and shrunk with 5 zero-margin priors',
   participants:'actual positive minutes; DNP excluded, not modelled', minimumFitGamesPerGroup:minimumFitGames},
  fitted:{wideGames,narrowGames,wideMinusNarrowResidualMinutes:contrast,wideExpectedMinutesDelta:delta},
  samples:{inputGames:games.length,trainingPlayerGames:train.length,validation:{
   games:new Set(validation.map(r=>r.game)).size,
   all:describe(validation,delta??0), wide:describe(validation.filter(r=>r.wide),delta??0)}},
  status:delta===null?'INSUFFICIENT_TRAINING':'DEVELOPMENT_ONLY',
  limitations:['Retrospective diagnostic, not a prospectively registered comparison. Baseline is a simple trailing mean, not the live model.',
   'No betting prices, player prop forecasts, availability effects, or profitability estimated. No same-day inputs used.',
   'Coverage gaps may change which appearances qualify; game-balanced rates do not make games or days independent.']};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==3)throw Error('Usage: node nba-rotation-risk-pilot.mjs input.json');
 process.stdout.write(JSON.stringify(rotationRiskPilot(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))),null,2)+'\n');
}
