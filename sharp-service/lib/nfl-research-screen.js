// Research quality screen only. A roster match never establishes game availability.
export function screenNflEstimate(c,context){
 const {team,quality,games,report,rosterTeam}=context;
 if(!team||!rosterTeam||team!==rosterTeam)return 'identity';
 if(report)return 'injuryReview';
 if(!['A','B','C'].includes(quality)||!(games>=6))return 'sample';
 if(!Number.isFinite(c.projectedMean)||!Number.isFinite(c.rawIndependentProbability)||
   c.rawIndependentProbability<=0||c.rawIndependentProbability>=1)return 'invalid';
 if(!(c.marketFairProbability>0&&c.marketFairProbability<1))return 'unpaired';
 // Quarantine large discrepancies for review. Never clip a probability to the boundary.
 if(Math.abs(c.rawIndependentProbability-c.marketFairProbability)>=0.20)return 'marketReview';
 return null;
}
