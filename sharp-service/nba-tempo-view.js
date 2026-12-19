import {candidate,statusFor} from './nba-tempo.js';
import {formatCentralTime} from './ui-format.js';

const signed=n=>(n>0?'+':'')+n.toFixed(1);
export function appendTempo(article,row,add,boxes,report,now){
 const model=candidate(row,boxes,now,(team,name)=>statusFor(row,team,name,report,now));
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
 add(article,'p','Line comparisons below use the original model.','muted');
}
