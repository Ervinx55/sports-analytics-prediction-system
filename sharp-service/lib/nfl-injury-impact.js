// Research priors in tenths of a point, not fitted player values.
// Only consume the validated, pregame team/week evidence from nflInjuryEvidence.
const offense = new Set('WR RB FB TE T OT LT RT C G OG OL LG RG'.split(' '));
const defense = new Set('DB CB S FS SS LB OLB ILB MLB DE DT NT DL EDGE'.split(' '));
export function injuryImpact(evidence, home, away, replay) {
  const losses = {home:0, away:0}, allowed = {home:0, away:0};
  const players = [];
  const usable = !replay && evidence.status === 'REPORT_OBSERVED' &&
    (evidence.sourceUpdatedAt || evidence.cbs?.agreementCount > 0);
  for (const r of usable ? evidence.reports : []) {
    const side = r.team === home ? 'home' : r.team === away ? 'away' : null;
    const points = r.reportStatus === 'Out' ? 3 : r.reportStatus === 'Doubtful' ? 2 : 0;
    const bucket = offense.has(r.position) ? losses : defense.has(r.position) ? allowed : null;
    if (!side || !points || !bucket) continue;
    const checks = evidence.cbs?.comparisons?.filter(c=>c.team===r.team && c.playerId===r.playerId) || [];
    if (checks.some(c=>c.comparison==='DIFFERENT') ||
        (!evidence.sourceUpdatedAt && !checks.some(c=>c.comparison==='AGREE'))) continue;
    bucket[side] = Math.min(12, bucket[side]+points);
    players.push({team:r.team,name:r.playerName,position:r.position,status:r.reportStatus});
  }
  const h = allowed.away-losses.home, a = allowed.home-losses.away;
  return {players, homePoints:h/10, awayPoints:a/10, total:(h+a)/10, homeMargin:(h-a)/10,
    adjustmentApplied:!!(h||a), productionEligible:false};
}
