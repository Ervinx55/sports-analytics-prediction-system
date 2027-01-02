import {candidate,statusFor,code} from './nba-tempo.js';
import {injury,teamAbsences} from './nba-manual.js';
import {formatCentralTime} from './ui-format.js';

const signed=n=>(n>0?'+':'')+n.toFixed(1);
export function appendTempo(article,row,add,boxes,report,now){
 const model=row.rotationModel;
 if(!model){
  add(article,'p','Adjusted projection unavailable · Need four complete recent box scores and a usable rotation for each team.','muted');
  return;
 }
 const sides=[[row.away,model.away],[row.home,model.home]];
 const missing=sides.filter(([,p])=>p.rotation.some(x=>x.status==='Unknown')).map(([team])=>team);
 const flags=sides.flatMap(([,p])=>p.rotation.filter(x=>['Questionable','Doubtful','Out'].includes(x.status)&&x.baseline>=10));
 add(article,'h4','Adjusted forecast · experimental');
 add(article,'strong',row.home+' '+signed(model.projectedHomeSpread)+' · Total '+model.projectedTotal.toFixed(1));
 add(article,'p',row.away+' '+model.projectedAwayPoints.toFixed(1)+' · '+row.home+' '+model.projectedHomePoints.toFixed(1)+' · Pace '+model.pace.toFixed(1));
 if(missing.length)add(article,'p','Injury data incomplete for '+missing.join(', ')+'. Missing statuses get no adjustment.','muted');
 if(missing.length<2)add(article,'p','NBA report · '+formatCentralTime(report.publishedAt),'muted');
 if(flags.length)add(article,'p',flags.map(p=>p.name+' · '+p.status).join(' / '));
 const panel=add(article,'details','');
 add(panel,'summary','Projected rotations & efficiency');
 add(panel,'p','Pace is possessions per 48 minutes. Offense and defense are points scored and allowed per 100 possessions. Only players in recent boxes are modeled. Questionable and doubtful players are conditional on playing.','muted');
 for(const [team,p] of sides){
  add(panel,'h4',team+' · '+p.n+' games');
  add(panel,'p','Pace '+p.pace.toFixed(1)+' · Offense '+p.off.toFixed(1)+' · Defense '+p.def.toFixed(1));
  add(panel,'p','Rotation change '+signed(p.adjustment)+' pts');
  for(const x of p.rotation)add(panel,'p',x.name+' · '+x.minutes.toFixed(1)+' min · '+x.status);
 }
 add(article,'p','Line comparisons use these projected rotations.','muted');
}

// Keep display metadata separate from the minutes and probability calculations.
function rotationAvailability(row,model,boxes,report,now){
 const players=[];
 let incomplete=false;
 for(const side of ['away','home']){
  const team=code(row[side]);
  const listed=teamAbsences({team,matchup:code(row.away)+'@'+code(row.home),start:row.startsAt},report,now);
  if(!listed||listed.some(p=>p.status==='Unknown'))incomplete=true;
  const samples=boxes.flatMap(box=>box.teams?.[team]?.players||[]);
  for(const {name,status} of model[side].rotation){
   if(!['Out','Doubtful','Questionable','Probable'].includes(status))continue;
   const ids=new Set(samples.filter(p=>p.name===name).map(p=>p.portraitId)
    .filter(id=>typeof id==='string'&&/^[1-9]\d{0,19}$/.test(id)));
   const detail=injury({player:name,team,matchup:code(row.away)+'@'+code(row.home),start:row.startsAt},report,now);
   const reason=detail.startsWith(status+' · ')?detail.slice(status.length+3):'';
   players.push({name,team,status,reason,portraitId:ids.size===1?[...ids][0]:null});
  }
  const key=name=>name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
  for(const p of listed||[]){
   if(!players.some(x=>x.team===team&&key(x.name)===key(p.name)))players.push({...p,outsideRotation:true});
  }
 }
 return {players,expiresAt:Math.min(Date.parse(report?.publishedAt)+5400000,Date.parse(report?.retrievedAt)+600000),incomplete:incomplete||[...model.home.rotation,...model.away.rotation].some(p=>p.status==='Unknown')};
}

// Always reprice from the untouched score history, never a previous adjustment.
export function projectGame(row,boxes,report,now){
 const fallback={...row,rotationNote:'Baseline only · Insufficient rotation data. No injury adjustment.'};
 if(!Array.isArray(boxes)||!Number.isFinite(row.homeWinProbability)||!Number.isFinite(row.awayWinProbability))return fallback;
 let model;
 try{
  model=candidate(row,boxes,now,(team,name)=>statusFor(row,team,name,report,now));
 }catch{return fallback;}
 if(!model)return fallback;
 const {projectedHomePoints,projectedAwayPoints,projectedHomeMargin,projectedHomeSpread,projectedTotal}=model;
 if(![projectedHomePoints,projectedAwayPoints,projectedHomeMargin,projectedHomeSpread,projectedTotal].every(Number.isFinite))return fallback;
 const homeWinProbability=Math.max(.02,Math.min(.98,1/(1+Math.exp(-projectedHomeMargin/7.45))));
 const players=[...model.home.rotation,...model.away.rotation];
 const availability=rotationAvailability(row,model,boxes,report,now);
 const outs=availability.players.filter(p=>p.status==='Out').map(p=>p.name);
 const pending=players.filter(p=>['Questionable','Doubtful'].includes(p.status)).map(p=>p.name);
 const rotationNote=['Pace & projected minutes',
  outs.length?'Out · '+outs.join(', '):'',
  pending.length?'Assumes playing · '+pending.join(', '):'',
  availability.incomplete?'Incomplete injury coverage · unknown statuses unchanged':'NBA report checked'
 ].filter(Boolean).join(' · ');
 return {...row,rotationModel:model,rotationNote,availability,projectedHomePoints,projectedAwayPoints,projectedHomeMargin,
  projectedHomeSpread,projectedTotal,homeWinProbability,awayWinProbability:1-homeWinProbability,productionEligible:false};
}
