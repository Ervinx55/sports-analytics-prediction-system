// Exploratory scoring distribution, separate from calibrated NFL market estimates.
// Shared pace links both scores. Within each pace, scoring events are Poisson.
function scoreMass(mean){
 let mass=[1];
 for(const [points,share] of [[7,.68],[6,.05],[3,.27]]){
  const rate=mean*share/points;
  const next=Array(160).fill(0);
  for(let n=0,p=Math.exp(-rate);n*points<next.length;n++,p*=rate/n){
   for(let i=0;i<mass.length&&i+n*points<next.length;i++)next[i+n*points]+=mass[i]*p;
  }
  mass=next;
 }
 return mass;
}

export function scoreDistribution(away,home){
 if(![away,home].every(x=>Number.isFinite(x)&&x>0&&x<=65))return null;
 const scenarios=[.85,1,1.15].map((pace,i)=>({
  a:scoreMass(away*pace),h:scoreMass(home*pace),weight:i===1?.5:.25
 }));
 return function chance(qualifies){
  let result=0;
  for(const {a,h,weight} of scenarios){
   for(let i=0;i<a.length;i++)for(let j=0;j<h.length;j++){
    if(qualifies(i,j))result+=a[i]*h[j]*weight;
   }
  }
  return result;
 };
}

// Dated manual inputs are kept out of model feeds, live prices and grading.
export const houPhi={
 away:'Houston Texans',home:'Philadelphia Eagles',kickoff:'2026-12-25T01:15:00Z',
 // Scoring offense, opposing points allowed, venue, offense injuries,
 // opponent absences, rain, market-implied points at HOU -6.5 / 35.5.
 awayInputs:[23.1,26.1,-1,-1,0,-1,21],
 homeInputs:[18.6,21.1,1,-5,.75,-1,14.5],
 stake:50,overPayout:100.90,underPayout:89.38
};

export function manualStudy(input){
 function estimate([offense,defense,venue,injury,opponent,weather,market]){
  const matchup=(offense+defense)/2+venue+injury+opponent+weather;
  return (matchup+market)/2;
 }
 const away=estimate(input.awayInputs),home=estimate(input.homeInputs);
 const chance=scoreDistribution(away,home);
 const combos=[['Over 29.5',input.overPayout,(a,h)=>a-h>=3&&a+h>=30],
               ['Under 44.5',input.underPayout,(a,h)=>a-h>=3&&a+h<=44]];
 return {away,home,total:away+home,over:chance((a,h)=>a+h>=36),
  combos:combos.map(([label,payout,qualifies])=>{
   const probability=chance(qualifies);
   return {label,payout,probability,breakEven:input.stake/payout,ev:probability*payout-input.stake};
  })};
}

export function renderStudy(parent,add,pct){
 if(parent.childElementCount)return;
 const s=manualStudy(houPhi);
 add(parent,'summary','Dec 24, 2026 · Texans at Eagles · Pregame study');
 add(parent,'strong','Houston '+s.away.toFixed(1)+' · Philadelphia '+s.home.toFixed(1)+' · Total '+s.total.toFixed(1));
 add(parent,'p','Houston by '+(s.away-s.home).toFixed(1)+' · Over 35.5 '+pct(s.over)+' · Manual scenario, not a cleared pick.');
 for(const c of s.combos){
  const group=add(parent,'div',undefined,'nfl-forecast');
  add(group,'strong','Houston −2.5 + '+c.label+' · '+(c.ev<0?'PASS':'Review'));
  add(group,'p','Joint chance '+pct(c.probability)+' · Break-even '+pct(c.breakEven));
  add(group,'small','Recorded $50 payout $'+c.payout.toFixed(2)+' · Expected net '+(c.ev<0?'−':'')+'$'+Math.abs(c.ev).toFixed(2));
 }
 add(parent,'p','Recorded Kalshi quotes only. Both combinations require a Houston win by at least three. The totals overlap from 30 through 44 points.');
 add(parent,'p','Houston scored 23.1 per game against a defense allowing 26.1. Philadelphia scored 18.6 against a defense allowing 21.1. We averaged each pair and moved one point from Houston to the home team.');
 add(parent,'p','Manual adjustments included −1 for Houston without Dell and Ingram, −5 for Philadelphia with McKee starting and Barkley out, +0.75 for Philadelphia facing Houston defensive absences, and −1 per team for rain and 10 mph wind.');
 add(parent,'p','The estimates blend those inputs equally with the 35.5 total and Houston −6.5. A shared pace simulation uses separate scoring distributions for field goals and touchdowns. This scenario has not been backtested.');
}
