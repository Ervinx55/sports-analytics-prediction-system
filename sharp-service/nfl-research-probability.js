// Same uncalibrated normal approximation as the NFL service. No market shrinkage.
function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const value = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1 / (1 + p * value);
  const y = 1 -
    (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) *
      t * Math.exp(-value * value);
  return sign * y;
}

function normalCdf(x, meanValue, standardDeviation) {
  return 0.5 * (
    1 + erf((x - meanValue) / (standardDeviation * Math.SQRT2))
  );
}

// Half-point boundaries remove the probability mass of a tie or push.
function conditionalEstimate(margin,sigma){
 const win=normalCdf(margin-.5,0,sigma);
 const loss=normalCdf(-margin-.5,0,sigma);
 return {conditional:win/(win+loss)};
}

export function rawNflEstimate(row,m){
 if(!Number.isFinite(m.independentHomeMargin)||!Number.isFinite(m.independentTotal)||
    m.independentTotal<=Math.abs(m.independentHomeMargin)||m.version!=='NFL Team Markets v3-shadow')return null;
 const team=['HOME','AWAY'].includes(row.side);
 const sign=row.side==='HOME'?1:-1;
 if(row.marketType==='moneyline'&&team&&row.line==null&&Number.isFinite(row.priceCheck?.conditionalMarketProbability))
  return conditionalEstimate(sign*m.independentHomeMargin,13.6);
 if(Number.isInteger(row.line)&&Number.isFinite(row.priceCheck?.conditionalMarketProbability)){
  if(row.marketType==='spread'&&team)return conditionalEstimate(sign*m.independentHomeMargin+row.line,13.6);
  if(row.marketType==='total'&&row.line>0&&['OVER','UNDER'].includes(row.side))
   return conditionalEstimate((row.side==='OVER'?1:-1)*(m.independentTotal-row.line),13.8);
 }
 if(row.priceCheck?.status!=='COMPARABLE'||!Number.isFinite(row.line)||Math.abs(row.line%1)!==.5)return null;
 if(row.marketType==='spread'&&team)return {probability:normalCdf(sign*m.independentHomeMargin+row.line,0,13.6)};
 if(row.marketType==='total'&&row.line>0&&['OVER','UNDER'].includes(row.side))
  return {probability:normalCdf((row.side==='OVER'?1:-1)*(m.independentTotal-row.line),0,13.8)};
 return null;
}
