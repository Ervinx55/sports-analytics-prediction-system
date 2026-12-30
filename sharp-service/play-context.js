// Display only. Never promote a research estimate or infer an original review.
export function playContext(row){
 const game=row.kind==='games';
 const history=row.supplemental&&!game&&!row.returnLabel&&row.playerSample;
 const season=row.historyMatch?.season;
 let why=row.reason||'No explanation was supplied for this price.';
 if(game&&row.projectedScore)why='Projected score · '+row.projectedScore+'. '+why;
 else if(game&&row.nflForecast?.game){
  const {away,home}=row.nflForecast.game;
  if([away,home].every(Number.isFinite))why='Projected score · '+row.away+' '+away.toFixed(1)+' · '+row.home+' '+home.toFixed(1)+'. '+why;
 }
 if(Array.isArray(history)&&history.length&&Number.isFinite(row.line)&&['OVER','UNDER'].includes(row.side)){
  const hits=history.filter(n=>row.side==='OVER'?n>row.line:n<row.line).length;
  why=hits+' of '+history.length+' '+(season?season+' ':'')+'appearances finished '+row.side.toLowerCase()+' '+row.line+'. The estimate adds one win and one loss to smooth the sample.';
 }
 const nflRisk=!game&&row.sport==='NFL'?
  ((row.weatherRisk?.hold||row.weatherRisk?.review)&&/^(passing|receiving)_/.test(row.marketType)?
   row.weatherRisk.label+' · Check active status and workload.':
   row.returnLabel?'Playing time and role may change after a return.':
   row.marketType==='rushing_yards'?'Participation unverified. Carry share and game score can change rushing volume.':
   row.historyMatch?.season?'Prior season only. Current role unknown.':
   'Participation unverified. Recheck workload and inactives before kickoff.'):null;
 const risk=row.liveStatus||nflRisk||row.weatherRisk?.label||
  (row.scheduleConflict?'Start time disputed.':game?
   (row.nflForecast?.historyOnly?'Starting quarterback unconfirmed.':'Experimental forecast. Recheck the lineup and price.'):
   row.returnLabel?'Workload may change.':
   season?'Prior season only. Current role unknown.':
   row.matchupIdentityStatus==='CONFLICT'?'Conflicting player or team records.':
   row.supplemental?'Participation unverified. Minutes and injuries can change the estimate.':
   row.propReadiness?.summary||'Check participation and workload before relying on this line.');
 return {why,risk};
}

export function whyLeg(parent,note,risk){
 const details=parent.ownerDocument.createElement('details');
 details.className='leg-why';
 const append=(tag,value)=>{
  const node=parent.ownerDocument.createElement(tag);
  node.textContent=value;
  details.append(node);
 };
 append('summary','Why this play?');
 append('p',typeof note==='string'&&note.trim()?note:'No original analysis was saved for this leg. It is tracked for results only.');
 if(risk)append('p','Main risk · '+risk);
 parent.append(details);
 return details;
}
