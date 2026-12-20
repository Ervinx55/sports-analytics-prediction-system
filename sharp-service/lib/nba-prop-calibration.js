// Research only. No approval, wager or live-decision writer is called here.
const probability=p=>Number.isFinite(p)&&p>=0&&p<=1;
const sigmoid=x=>1/(1+Math.exp(-x));
const logit=p=>Math.log(Math.max(.00001,p)/Math.max(.00001,1-p));
const price=x=>Number.isInteger(x)&&Math.abs(x)>=100&&Math.abs(x)<=100000;
export const implied=o=>!price(o)?null:o>0?100/(100+o):o/(o-100);

export function eligible(r){
 if(!r||!probability(r.model)||!probability(r.fair)||!price(r.odds)||!price(r.opposite))return false;
 const a=implied(r.odds),b=implied(r.opposite);
 return Math.abs(a/(a+b)-r.fair)<1e-6 && r.available!==false &&
  ['points','rebounds','assists'].includes(r.stat)&&['OVER','UNDER'].includes(r.side)&&
  Number.isFinite(r.line)&&r.line>0&&Number.isFinite(r.tip)&&Number.isFinite(r.issued)&&r.issued<r.tip&&
  [r.forecast,r.quote,r.otherQuote].every(t=>Number.isFinite(t)&&t<=r.issued&&r.issued-t<=600000);
}

export function outcome(r){
 if(!Number.isFinite(r.actual)||r.actual<0||r.actual===r.line)return null;
 return Number((r.actual>r.line)===(r.side==='OVER'));
}

// Regularized Platt scaling. Only labels actually available at the cutoff may enter.
export function fitCalibration(rows,cutoff){
 if(!Number.isFinite(cutoff))throw Error('Missing cutoff');
 const pairs=rows.filter(r=>eligible(r)&&r.tip<cutoff&&r.settled>r.tip&&r.settled<cutoff&&outcome(r)!==null)
  .map(r=>[logit(r.model),outcome(r)]);
 if(pairs.length<200||new Set(pairs.map(x=>x[1])).size<2)throw Error('Insufficient settled training data');
 let intercept=0,slope=0;
 for(let i=0;i<40;i++){
  let g=intercept,h=5*slope,aa=1,ab=0,bb=5;
  for(const [x,y] of pairs){
   const p=sigmoid(intercept+slope*x),w=p*(1-p);
   g+=p-y;h+=(p-y)*x;aa+=w;ab+=w*x;bb+=w*x*x;
  }
  const det=aa*bb-ab*ab,da=(bb*g-ab*h)/det,db=(aa*h-ab*g)/det;
  intercept-=da;slope-=db;
  if(Math.max(Math.abs(da),Math.abs(db))<1e-9)break;
 }
 // Preserve ordering. A reversed training signal cannot justify flipping sides.
 if(slope<0){
  slope=0;intercept=logit((1+pairs.reduce((n,x)=>n+x[1],0))/(pairs.length+2));
 }
 return {cutoff,intercept,slope,n:pairs.length};
}

export function scoreProp(r,fit){
 const blocked={productionEligible:false,decision:'BLOCKED'};
 if(!eligible(r)||![fit?.cutoff,fit?.intercept,fit?.slope].every(Number.isFinite)||
    fit.slope<0||r.issued<fit.cutoff||r.conflict===true)return blocked;
 const status=String(r.availability||'UNKNOWN').toUpperCase();
 if(!['AVAILABLE','UNKNOWN','PROBABLE','QUESTIONABLE'].includes(status))return blocked;
 const calibrated=sigmoid(fit.intercept+fit.slope*logit(r.model));
 // Fixed sensitivity weights, not learned injury probabilities.
 const weights={
  availability:({AVAILABLE:1,PROBABLE:.9,UNKNOWN:.75,QUESTIONABLE:.5})[status],
  minutes:!Number.isFinite(r.mins)||r.mins<=0 ? .5:r.mins<20 ? .65:r.mins<28 ? .85:1,
  freshness:r.issued-Math.min(r.quote,r.otherQuote)<=300000?1:.75,
  role:r.uncertainRole===true ? .7:1,
  matchup:r.conflictingMatchup===true ? .8:1
 };
 const confidence=Object.values(weights).reduce((x,y)=>x*y,1);
 const weighted=r.fair+confidence*(calibrated-r.fair);
 const breakeven=implied(r.odds);
 const decide=p=>p<=breakeven?'AVOID':p-r.fair>=.03?'WATCH':'SECONDARY_WATCH';
 return {...blocked,decision:decide(weighted),calibrated,weighted,weights,confidence,breakeven,
  rawDecision:decide(r.model),calibratedDecision:decide(calibrated),
  weightOnlyDecision:decide(r.fair+confidence*(r.model-r.fair))};
}
