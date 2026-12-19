// Experimental sensitivity analysis. No sportsbook data enters the adjustments.
const day=86400000;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const metrics={PTS:'points',REB:'rebounds',AST:'assists','3PT':'threesMade'};
export function participation(status='Unknown'){
  if(/^(Out|Doubtful)\b/i.test(status))return 'withhold';
  if(/^(Questionable|Probable|Unknown)\b/i.test(status)||/minutes? (limit|restriction)|return to competition/i.test(status))return 'conditional';
  return /^(Available|Not listed)\b/i.test(status)?'unconfirmed':'conditional';
}

function defenseRate(metric,defense){
  if(!defense?.complete||!Array.isArray(defense.facts))return 0;
  const splits=defense.facts.filter(f=>f.metric===metric);
  if(!splits.length||splits.some(f=>!Number.isFinite(f.diff)||!Number.isFinite(f.sampleSize)||f.sampleSize<5))return 0;
  // Never pick the friendlier position. Disagreement means no adjustment.
  if(splits.some(f=>Math.sign(f.diff)!==Math.sign(splits[0].diff)))return 0;
  const conservative=Math.min(...splits.map(f=>Math.abs(f.diff)*f.sampleSize/(f.sampleSize+20)));
  return Math.sign(splits[0].diff)*Math.min(0.05,conservative/100);
}

export function adjustments(row,games,baseMinutes,context){
  const status=context.status||'Unknown';
  const recent=games.slice(0,5).map(g=>g.minutes).sort((a,b)=>a-b);
  const median=recent[2];
  let minutes=clamp((baseMinutes+median)/2,baseMinutes-4,Math.min(48,baseMinutes+4));
  const injuryReturn=/^(Probable|Questionable|Available)\b/i.test(status)&&
    /injury|illness|reconditioning|management/i.test(status)&&Date.parse(row.start)-games[0].time>=7*day;
  if(injuryReturn)minutes=Math.min(minutes,recent[1]);

  const keys=row.market==='PRA'?['PTS','REB','AST']:[row.market];
  const rates=keys.map(k=>defenseRate(metrics[k],context.defense));
  const scale=Math.abs(minutes-baseMinutes)<1e-9?1:minutes/baseMinutes;
  const values=games.map(g=>scale*(rates.every(r=>r===0)?g[row.market]:
    keys.reduce((sum,k,i)=>sum+g[k]*(1+rates[i]),0)));
  return {minutes,values,injuryReturn,baseMinutes,conditional:injuryReturn||participation(status)==='conditional',
    defense:keys.map((k,i)=>k+' '+(rates[i]===0?'unchanged':(rates[i]>0?'+':'')+(100*rates[i]).toFixed(1)+'%')).join(' · ')};
}
