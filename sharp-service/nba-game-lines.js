// Explicit NBA provider names. Display aliases and fuzzy matches are unsafe
// for linking a price to a particular opponent and side.
const clubs=new Map();
for(const entry of [
 'ATL Atlanta Hawks','BOS Boston Celtics','BKN Brooklyn Nets','CHA Charlotte Hornets',
 'CHI Chicago Bulls','CLE Cleveland Cavaliers','DAL Dallas Mavericks','DEN Denver Nuggets',
 'DET Detroit Pistons','GSW Golden State Warriors','HOU Houston Rockets','IND Indiana Pacers',
 'LAC LA Clippers','LAL Los Angeles Lakers','MEM Memphis Grizzlies','MIA Miami Heat',
 'MIL Milwaukee Bucks','MIN Minnesota Timberwolves','NOP New Orleans Pelicans','NYK New York Knicks',
 'OKC Oklahoma City Thunder','ORL Orlando Magic','PHI Philadelphia 76ers','PHX Phoenix Suns',
 'POR Portland Trail Blazers','SAC Sacramento Kings','SAS San Antonio Spurs','TOR Toronto Raptors',
 'UTA Utah Jazz','WAS Washington Wizards'
]){
 const code=entry.slice(0,3);
 clubs.set(code,code);
 clubs.set(entry.slice(4).toUpperCase(),code);
}
for(const [alias,code] of Object.entries({GS:'GSW',NY:'NYK',NO:'NOP',SA:'SAS',UTAH:'UTA',WSH:'WAS',PHO:'PHX','LOS ANGELES CLIPPERS':'LAC'}))clubs.set(alias,code);
const club=name=>clubs.get(String(name).trim().toUpperCase());

export function lineEstimate(game,market,side,line){
 if(!Number.isFinite(line)||Math.abs(line%1)!==0.5)return null;
 let points,scale;
 if(market==='spread'&&['HOME','AWAY'].includes(side)&&Number.isFinite(game.projectedHomeMargin)){
  points=(side==='HOME'?1:-1)*game.projectedHomeMargin+line;
  scale=7.45; // Same logistic scale as the winner baseline.
 }else if(market==='total'&&['OVER','UNDER'].includes(side)&&line>0&&Number.isFinite(game.projectedTotal)){
  points=(side==='OVER'?1:-1)*(game.projectedTotal-line);
  scale=11; // Exploratory assumption, roughly 20 points standard deviation.
 }else return null;
 const probability=Math.max(.02,Math.min(.98,1/(1+Math.exp(-points/scale))));
 return {points,probability};
}

// Shared by the Board and Games. Never turn a diagnostic gap into clearance.
export function nbaGameHold(row,now=Date.now()){
 if(row.sport!=='NBA'||row.kind!=='games')return null;
 const a=row.availability, reasons=[];
 if(!['WATCH','BUY'].includes(row.forecastDecision))reasons.push(row.forecastDecision==='AVOID'?'Forecast marked AVOID':'No cleared game forecast');
 if(!row.nbaLineEstimate||a?.incomplete!==false||!Array.isArray(a.players)||!Number.isFinite(a.expiresAt)||now>=a.expiresAt)
  reasons.push('Missing, incomplete or expired rotation report');
 else for(const team of new Set(a.players.map(p=>p.team))){
  const players=a.players.filter(p=>p.team===team);
  const out=players.filter(p=>p.status==='Out').length;
  const pending=players.filter(p=>['Doubtful','Questionable'].includes(p.status));
  if(out>=3)reasons.push(team+' · '+out+' out');
  if(pending.length)reasons.push(team+' · '+pending.map(p=>p.name+' ('+p.status+')').join(', '));
 }
 return reasons.join(' · ')||null;
}

export function withGameEstimate(row,games){
 if(row.sport!=='NBA'||row.kind!=='games'||!['game','unverified'].includes(row.period)||row.available!==true||
    row.quoteConflict||!['moneyline','spread','total'].includes(row.marketType))return row;
 const home=club(row.home),away=club(row.away);
 if(!home||!away||home===away)return row;
 for(const [id,code] of [[row.homeID,home],[row.awayID,away]]){
  if(id&&/_NBA$/i.test(id)&&club(id.slice(0,-4).replaceAll('_',' '))!==code)return row;
 }
 const matches=games.filter(g=>club(g.home)===home&&club(g.away)===away&&Date.parse(g.startsAt)===Date.parse(row.startsAt));
 if(matches.length!==1)return row;
 const game=matches[0];
 // The scoreboard and the quote use different provider IDs. Preserve both
 // after the unique two-team and tip-time match above.
 const context=game.teamScoringContext;
 if(row.period==='game'&&row.eventID&&game.eventId&&context?.headToHead?.eventId===game.eventId)
  row={...row,teamScoringContext:{...context,headToHead:{...context.headToHead,sourceEventId:game.eventId,eventId:row.eventID}}};
 if(row.model!=null)return row;
 const rotationNote=game.rotationNote||'No injury or rotation adjustment.';
 if(row.marketType==='moneyline'){
  const {homeWinProbability:h,awayWinProbability:a}=game;
  if(!['HOME','AWAY'].includes(row.side)||![h,a].every(p=>Number.isFinite(p)&&p>=0&&p<=1)||Math.abs(h+a-1)>1e-8)return row;
  const probability=row.side==='HOME'?h:a;
  const comparable=row.period==='game'&&row.priceCheck?.status==='COMPARABLE'&&Number.isFinite(row.market);
  return {...row,forecastDecision:game.decision,availability:game.availability,rotationNote,nbaLineEstimate:true,productionEligible:false,
   fullGameLine:row.player+' win '+(probability*100).toFixed(1)+'%',
   model:comparable?probability:null,status:comparable?'SHADOW':'QUOTE ONLY',
   reason:'Experimental full-game win estimate. '+rotationNote+' · Research only.'};
 }
 const projected=row.marketType==='total'?game.projectedTotal:game.projectedHomeSpread;
 if(!Number.isFinite(projected))return row;
 const fullGameLine=row.marketType==='total'?projected.toFixed(1):game.home+' '+(projected>0?'+':'')+projected.toFixed(1);
 const reference={...row,forecastDecision:game.decision,availability:game.availability,projectedScore:[game.projectedAwayPoints,game.projectedHomePoints].every(Number.isFinite)?game.away+" "+game.projectedAwayPoints.toFixed(1)+" · "+game.home+" "+game.projectedHomePoints.toFixed(1):null,fullGameLine,rotationNote,nbaLineEstimate:true,productionEligible:false};
 if(row.period!=='game'||row.priceCheck?.status!=='COMPARABLE')return {...reference,
  reason:row.period!=='game'?'Full-game projection only. The provider did not verify the quote period.':'Full-game projection only. '+(row.priceCheck?.summary||'No verified price pair.')};
 const estimate=lineEstimate(matches[0],row.marketType,row.side,row.line);
 if(!estimate)return reference;
 return {...reference,model:estimate.probability,status:'SHADOW',productionEligible:false,
  reason:'Experimental full game · '+(estimate.points>0?'+':'')+estimate.points.toFixed(1)+' pts vs line · '+rotationNote+' · Research only.'};
}

export function appendLineInputs(article,game,add,clock){
 const panel=add(article,'details','');
 add(panel,'summary','Compare a sportsbook line');
 for(const spread of [true,false]){
  if(!spread&&!Number.isFinite(game.projectedTotal))continue;
  const label=add(panel,'label',spread?game.home+' spread (include sign)':'Game total');
  const input=add(label,'input','');
  input.type='text';
  input.placeholder=spread?'e.g. -3.5':'e.g. 225.5';
  input.style.cssText='display:block;width:100%;box-sizing:border-box;padding:10px;font-size:16px;margin:6px 0';
  const output=add(panel,'output','');
  input.addEventListener('input',()=>{
   const raw=input.value.trim();
   if(!raw){output.textContent='';return;}
   if(Date.parse(game.startsAt)<=clock()){output.textContent='Game started';return;}
   const line=/^[+-]?\d{1,3}(?:\.\d+)?$/.test(raw)?Number(raw):NaN;
   const estimate=lineEstimate(game,spread?'spread':'total',spread?'HOME':'OVER',line);
   if(!estimate){output.textContent='Enter a half-point line. Whole lines can push.';return;}
   const {points,probability}=estimate;
   const a=spread?game.home:'Over',b=spread?game.away:'Under';
   output.textContent=a+' '+(100*probability).toFixed(1)+'% · '+b+' '+(100*(1-probability)).toFixed(1)+'% · '+
     (Math.abs(points)<0.05?'Even':Math.abs(points).toFixed(1)+' pts toward '+(points>0?a:b));
  });
 }
 add(panel,'p','Full game including overtime. Experimental probabilities use assumed scoring variability. Check current prices and availability.','muted');
}
