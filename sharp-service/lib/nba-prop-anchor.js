// Research-only logistic regression. The de-vigged market logit is a fixed offset.
const sigmoid=x=>1/(1+Math.exp(-x));
const logit=p=>Math.log(p/(1-p));
const clip=(x,b)=>Math.max(-b,Math.min(b,x));
const markets=['points','rebounds','assists'];
const finite=Number.isFinite;
export const implied=o=>Number.isInteger(o)&&Math.abs(o)>=100&&Math.abs(o)<=100000?
 (o>0?100/(100+o):o/(o-100)):null;
const fresh=(t,at)=>finite(t)&&t<=at&&at-t<=600000;
const aligned=(a,b,at)=>fresh(a,at)&&fresh(b,at)&&Math.abs(a-b)<=60000;
function fairPrice(q,at){
 const a=implied(q.odds),b=implied(q.opposite);
 return a&&b&&a+b>=1&&a+b<=1.2&&aligned(q.quote,q.otherQuote,at)?a/(a+b):null;
}
export function validProp(r){
 if(!r||!markets.includes(r.stat)||!['OVER','UNDER'].includes(r.side)||
    !finite(r.line)||r.line<=0||r.line%1!==.5||!finite(r.issued)||!finite(r.tip)||r.issued>=r.tip||
    !fresh(r.forecast,r.issued)||r.available===false||r.conflict===true||
    !finite(r.model)||r.model<0||r.model>1||!finite(r.fair)||
    !['UNKNOWN','AVAILABLE','QUESTIONABLE','PROBABLE'].includes(String(r.availability??'UNKNOWN').toUpperCase()))return false;
 const fair=fairPrice(r,r.issued);
 return fair!==null&&Math.abs(fair-r.fair)<1e-6;
}
const same=(r,q)=>q&&['game','player','stat','line','side','tip'].every(k=>r[k]!=null&&q[k]===r[k]);
function extras(r){
 const books=new Map();
 for(const q of r.sharp||[]){
  if(!same(r,q)||!['pinnacle','circa','bookmaker'].includes(q.book)||q.available!==true)continue;
  const p=fairPrice(q,r.issued);
  if(p!=null)books.set(q.book,p);
 }
 const injury=r.usage;
 const delta=same(r,injury)&&injury.verified===true&&fresh(injury.at,r.issued)&&finite(injury.overProbabilityDelta)?
  clip(injury.overProbabilityDelta,.2):0;
 const consensus=books.size>=2?[...books.values()].reduce((a,b)=>a+b,0)/books.size:null;
 return [consensus==null?0:clip(logit(consensus)-logit(r.fair),.6),delta];
}
export const variants=['projection','byMarket','defense','rotation','full'];
function features(r,variant){
 const sign=r.side==='OVER'?1:-1;
 const diff=clip(logit(Math.min(.995,Math.max(.005,r.model)))-logit(r.fair),1.5);
 const x=[diff];
 if(variant==='projection')return x;
 for(const m of markets)x.push(r.stat===m?diff:0);
 if(variant==='byMarket')return x;
 const defense=finite(r.defense)&&r.defense>0?clip((r.defense-115)/20,1):0;
 const minutes=finite(r.mins)&&r.mins>0&&finite(r.average)&&r.average>0?clip((r.mins-r.average)/10,1):0;
 const uncertainty=String(r.availability).toUpperCase()==='QUESTIONABLE'||!(r.sample>=5)||!(r.mins>=20);
 const [sharp,usage]=variant==='full'?extras(r):[0,0];
 for(const m of markets){
  const dir=m===r.stat?sign:0;
  if(variant!=='rotation')x.push(dir*defense);
  if(variant!=='defense')x.push(dir*minutes,dir&&uncertainty?diff:0);
 }
 if(variant==='full')x.push(sharp,sign*usage);
 return x;
}
export function grade(r){
 if(!Number.isInteger(r.actual)||r.actual<0||r.actual===r.line)return null;
 return Number((r.actual>r.line)===(r.side==='OVER'));
}
// Cyclic Newton steps on the ridge-penalized log likelihood.
// Zero coefficients reproduce the market exactly. No intercept pulls prices to 50%.
export function trainAnchor(rows,cutoff,variant='full'){
 if(!finite(cutoff)||!variants.includes(variant))throw Error('Invalid anchor specification');
 const examples=rows.filter(r=>validProp(r)&&r.tip<cutoff&&finite(r.settled)&&r.settled>r.tip&&r.settled<cutoff&&grade(r)!=null)
  .map(r=>({x:features(r,variant),y:grade(r),z:logit(r.fair)}));
 if(examples.length<200||new Set(examples.map(e=>e.y)).size<2)throw Error('Insufficient pre-cutoff results');
 const beta=examples[0].x.map(()=>0);
 for(let round=0;round<80;round++){
  let change=0;
  for(let j=0;j<beta.length;j++){
   const lambda=j===0?10:30;
   let g=-lambda*beta[j],h=lambda;
   for(const e of examples){
    const v=e.x[j];if(!v)continue;
    const p=sigmoid(e.z);
    g+=v*(e.y-p);h+=v*v*p*(1-p);
   }
   const step=g/h;
   beta[j]+=step;change=Math.max(change,Math.abs(step));
   for(const e of examples)e.z+=step*e.x[j];
  }
  if(change<1e-7)break;
 }
 return {variant,cutoff,beta,n:examples.length};
}
export function scoreAnchor(r,fit){
 const blocked={productionEligible:false,decision:'BLOCKED'};
 if(!validProp(r)||!finite(fit?.cutoff)||r.issued<fit.cutoff||!variants.includes(fit.variant))return blocked;
 const x=features(r,fit.variant);
 if(!Array.isArray(fit.beta)||fit.beta.length!==x.length||!fit.beta.every(finite))return blocked;
 const adjustment=x.reduce((a,v,j)=>a+v*fit.beta[j],0);
 const probability=sigmoid(logit(r.fair)+adjustment);
 const edge=probability-r.fair,breakeven=implied(r.odds);
 return {...blocked,probability,edge,breakeven,decision:probability<=breakeven?'AVOID':edge>=.03?'WATCH':'SECONDARY_WATCH'};
}
