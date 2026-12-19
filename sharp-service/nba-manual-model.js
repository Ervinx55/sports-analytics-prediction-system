import {adjustments,participation} from './nba-matchup-model.js';
// Conditional on playing a comparable role. No prices or market probabilities enter the fit.
const day=86400000;
const average=(values,weights)=>values.reduce((sum,x,i)=>sum+x*weights[i],0)/weights.reduce((a,b)=>a+b,0);
const name=s=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

export function project(row,history,now=Date.now(),context=null){
  const unavailable=reason=>({reason,productionEligible:false});
  if(context&&participation(context.status)==='withhold')return unavailable('Out or doubtful');
  if(!history||!Array.isArray(history.games)||!Number.isFinite(history.asOf)||
    history.asOf>now+5000||now-history.asOf>300000||!(Date.parse(row.start)>now))
    return unavailable('Current game log unavailable');
  const games=history.games.slice(0,20);
  if(games.length<10)return unavailable('Need 10 current-team appearances');
  if(games.some((g,i)=>!Number.isFinite(g.time)||g.time>=Math.min(history.asOf,now)||
      now-g.time>90*day||(i&&g.time>=games[i-1].time)||!(g.minutes>0&&g.minutes<=80)||
      !Number.isInteger(g[row.market])||g[row.market]<0))
    return unavailable('Incomplete or conflicting game log');
  if(now-games[0].time>10*day)return unavailable('No appearance in the past 10 days');
  const weights=games.map((_,i)=>2**(-i/10));
  const raw=games.map(g=>g[row.market]);
  const baseMean=average(raw,weights),baseMinutes=average(games.map(g=>g.minutes),weights);
  const recent=games.slice(0,3).reduce((sum,g)=>sum+g.minutes,0)/3;
  if(baseMinutes<12||baseMinutes>48||Math.abs(recent-baseMinutes)>7)return unavailable('Playing time too low or unstable');
  const adj=context?adjustments(row,games,baseMinutes,context):null;
  const values=adj?.values??raw,minutes=adj?.minutes??baseMinutes;
  if(values.some(x=>!Number.isFinite(x)||x<0))return unavailable('Missing components');
  const mean=average(values,weights);
  // Smooth each appearance at adjacent integer outcomes. The symmetric kernel
  // preserves the mean, including zero, and PRA stays paired within each game.
  const mass=new Map();
  function add(x,w){mass.set(x,(mass.get(x)??0)+w);}
  // Split fractional projections across adjacent counts to preserve the mean.
  function smooth(x,w){
    const radius=Math.min(x,Math.max(1,Math.round(Math.sqrt(mean)*0.6)));
    for(let j=-radius;j<=radius;j++)add(x+j,w*(radius+1-Math.abs(j))/(radius+1)**2);
  }
  values.forEach((value,i)=>{
    const low=Math.floor(value),fraction=value-low;
    smooth(low,weights[i]*(1-fraction));
    if(fraction)smooth(low+1,weights[i]*fraction);
  });
  const result={mean,minutes,baseMean,baseMinutes,defense:adj?.defense,
    injuryReturn:adj?.injuryReturn,conditional:adj?.conditional,n:games.length,last:games[0].time,productionEligible:false};
  if(!Number.isFinite(row.line)||row.line%1!==0.5)return {...result,reason:'Push possible · comparison withheld'};
  const total=weights.reduce((a,b)=>a+b,0);
  const above=[...mass].reduce((sum,[x,w])=>sum+(x>row.line?w:0),0);
  // Suppress tail extrapolation and avoid exact zero or one from a small sample.
  if(above<0.001||total-above<0.001)return {...result,reason:'Line outside supported range'};
  return {...result,over:(above+0.5)/(total+1)};
}

export function createLogLoader(fetcher=fetch,clock=Date.now){
  const cache=new Map();
  return async (row,roster)=>{
    if(roster?.status!=='AVAILABLE'||!(Date.parse(roster.expiresAt)>clock()))return null;
    const found=roster.players.filter(p=>[p.name,p.displayName].some(s=>name(s)===name(row.player)));
    if(found.length!==1||!/^\d+$/.test(found[0].espnPlayerID))return null;
    const athlete=found[0].espnPlayerID,key=row.team+':'+athlete;
    const old=cache.get(key);
    if(old?.until>clock())return old.promise;
    if(cache.size>=100)cache.delete(cache.keys().next().value);
    const entry={until:Infinity};
    const args=new URLSearchParams({mode:'nba-manual-history',team:row.team,athlete});
    entry.promise=fetcher('/api/edge-vnext?'+args,{signal:AbortSignal.timeout(15000),cache:'no-store'})
      .then(r=>r.ok?r.json():null).then(data=>{
        if(!data||data.athlete!==athlete||data.teamId!==roster.espnTeamId||!Number.isFinite(data.asOf))throw Error();
        entry.until=Math.min(clock()+300000,data.asOf+300000);
        return data;
      }).catch(()=>{entry.until=clock()+30000;return null;});
    cache.set(key,entry);
    return entry.promise;
  };
}

export function compareSides(model,market,row){
  if(!Number.isFinite(model?.over)||market?.status!=='COMPARABLE'||
    !Number.isFinite(market.marketProbability))return [];
  return ['Over','Under'].map((side,i)=>{
    const probability=i?1-model.over:model.over;
    const fair=i?1-market.marketProbability:market.marketProbability;
    const odds=i?row.under:row.over;
    const required=odds>0?100/(100+odds):-odds/(100-odds);
    return {side,probability,fair,gap:probability-fair,required,margin:probability-required};
  });
}
