// Research candidate. Never changes frozen winner probabilities or authorizes a pick.
import {injury} from './nba-manual.js';
export const code=s=>({GS:'GSW',NY:'NYK',SA:'SAS',NO:'NOP',UTAH:'UTA',WSH:'WAS',PHO:'PHX'}[s]||s);
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
const day=86400000;
export function statusFor(game,team,player,report,now){
 const status=injury({player,team:code(team),matchup:code(game.away)+'@'+code(game.home),start:game.startsAt},report,now);
 return status.split(' · ')[0];
}

// One box contains both teams and the time the final was received.
export function makeTeamSample(team,opponent){
 const players=team.players;
 if(!Array.isArray(players)||players.length<5||new Set(players.map(p=>p.name)).size!==players.length||
   players.some(p=>!p.name||!Number.isFinite(p.minutes)||p.minutes<=0||p.minutes>75||!Number.isInteger(p.points)||p.points<0)||
   sum(players,p=>p.points)!==team.points)return null;
 const mins=sum(players,p=>p.minutes),extra=Math.round((mins-240)/25),length=48+5*extra;
 if(extra<0||extra>6||Math.abs(mins-length*5)>5)return null;
 const possessions=(team.poss+opponent.poss)/2;
 const pace=possessions*48/length;
 if(![team.poss,opponent.poss,pace].every(Number.isFinite)||pace<75||pace>130||Math.abs(team.poss-opponent.poss)>16)return null;
 return {pace,off:team.points*100/possessions,def:opponent.points*100/possessions,
  players:players.map(p=>({...p,minutes:p.minutes*240/mins,points:p.points*48/length}))};
}

function profile(team,boxes,status){
 const recent=boxes.map(x=>x.teams[team]).filter(Boolean).slice(0,5);
 if(recent.length<4)return null;
 const avg=f=>sum(recent,f)/recent.length;
 const weights=recent.map((_,i)=>.75**i);
 const players=new Map();
 recent.forEach((g,i)=>{
  for(const p of g.players){
   if(!players.has(p.name))players.set(p.name,{name:p.name,minutes:0,points:0,weighted:0});
   const a=players.get(p.name);
   a.minutes+=p.minutes;a.points+=p.points;a.weighted+=p.minutes*weights[i];
  }
 });
 const rotation=[...players.values()].map(p=>{
  const state=status(team,p.name);
  // Only confirmed outs remove minutes. Treat unresolved players as conditional.
  const weight=state==='Out'?0:p.weighted;
  const rate=(p.points+40*.47)/(p.minutes+40);
  return {name:p.name,status:state,weight,rate,baseline:p.minutes/recent.length,minutes:0};
 });
 let pool=rotation.filter(p=>p.weight>0),left=240;
 while(pool.length&&left>0){
  const scale=left/sum(pool,p=>p.weight);
  const capped=pool.filter(p=>p.weight*scale>40);
  if(!capped.length){for(const p of pool)p.minutes=p.weight*scale;left=0;break;}
  for(const p of capped){p.minutes=40;left-=40;}
  pool=pool.filter(p=>!capped.includes(p));
 }
 if(left>0)return null;
 const adjustment=clamp(.5*sum(rotation,p=>(p.minutes-p.baseline)*p.rate),-6,6);
 return {n:recent.length,pace:avg(g=>g.pace),off:avg(g=>g.off),def:avg(g=>g.def),adjustment,
  rotation:rotation.sort((a,b)=>b.minutes-a.minutes)};
}

export function candidate(row,history,now,status=()=> 'Unknown'){
 if(!Number.isFinite(row.projectedTotal)||!Number.isFinite(row.projectedHomeMargin)||
    !(now<Date.parse(row.startsAt)))return null;
 const boxes=history.filter(g=>g.id!==row.eventId&&g.start<g.received&&g.received<=now&&now-g.start<=21*day)
  .sort((a,b)=>b.start-a.start);
 if(new Set(boxes.map(g=>g.id)).size!==boxes.length)return null;
 const h=profile(code(row.home),boxes,status),a=profile(code(row.away),boxes,status);
 if(!h||!a)return null;
 const pace=(h.pace+a.pace)/2;
 // Blend a short sample with the schedule-adjusted 21-day estimates.
 const homeRaw=pace*(h.off+a.def)/200+1,awayRaw=pace*(a.off+h.def)/200-1;
 const home=.65*row.projectedHomePoints+.35*homeRaw,away=.65*row.projectedAwayPoints+.35*awayRaw;
 if(![home,away].every(Number.isFinite))return null;
 const hp=home+h.adjustment,ap=away+a.adjustment;
 return {home:h,away:a,pace,beforeRotation:{margin:home-away,total:home+away},
  projectedHomePoints:hp,projectedAwayPoints:ap,projectedHomeMargin:hp-ap,projectedHomeSpread:ap-hp,
  projectedTotal:hp+ap,productionEligible:false};
}
