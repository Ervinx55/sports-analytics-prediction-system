function propMatchupIdentity(row,event,player){
  const prop=player?.prop,matchup=event?.matchup;
  if(!prop||!matchup)return null;
  const teamId=prop.providerTeamID,homeId=matchup.home?.id,awayId=matchup.away?.id;
  const teamSide=teamId===homeId?'home':teamId===awayId?'away':null;
  const opponentTeamId=teamSide==='home'?awayId:teamSide==='away'?homeId:null;
  if(![teamId,opponentTeamId].every(id=>typeof id==='string'&&id.endsWith('_NFL'))||teamId===opponentTeamId
    ||!teamSide||(prop.teamSide&&prop.teamSide!==teamSide))return null;
  const suppliedPosition=typeof prop.playerPosition==='string'?prop.playerPosition.trim().toUpperCase():null;
  const position=/^(QB|RB|FB|WR|TE|K)$/.test(suppliedPosition||'')?suppliedPosition:null;
  return {contract:'edge-matchup-identity-v1',sport:'NFL',eventID:row.eventID,playerID:row.playerID,
    startsAt:new Date(row.startsAt).toISOString(),teamId,opponentTeamId,
    position,
    source:'SportsGameOdds event roster',positionSource:position?'SportsGameOdds event roster':null};
}

/** Display only: expose the existing independent scoring baseline as a
 * research snapshot. Do not promote market-only probabilities to forecasts. */
export function researchGameForecasts(data,now=Date.now()){
 const generated=Date.parse(data?.generatedAt);
 if(data?.productionEligible!==false||data.productionWeight!==0||!Number.isFinite(generated)||
   generated>now||now-generated>10*60_000||!Array.isArray(data.events))return [];
 const seen=new Set();
 return data.events.flatMap(event=>{
  const readiness=event.forecastReadiness, model=event.model;
  const start=Date.parse(event.startsAt),asOf=Date.parse(readiness?.asOf);
  const home=event.matchup?.home?.name,away=event.matchup?.away?.name;
  const margin=model?.independentHomeMargin,total=model?.independentTotal,id=event.eventID;
  if(event.available!==true||readiness?.available!==true||readiness.historicalReplay!==false||
    readiness.scope!=='quarterback_source_agreement'||model?.productionEligible!==false||
    typeof id!=='string'||!id||seen.has(id)||!Number.isFinite(start)||start<=now||
    !Number.isFinite(asOf)||asOf>generated||now-asOf>10*60_000||
    typeof home!=='string'||typeof away!=='string'||!home||!away||home===away||
    ![margin,total].every(Number.isFinite)||total<=0||total>150||Math.abs(margin)>total)return [];
  seen.add(id);
  return [{id,home,away,startsAt:event.startsAt,asOf:readiness.asOf,margin,total,
   weatherRisk:event.gameContext?.weatherRisk,injuryImpact:event.gameContext?.injuryImpact,homeQB:event.gameContext?.homeQB,awayQB:event.gameContext?.awayQB,
   homeScore:Math.round((total+margin)/2),awayScore:Math.round((total-margin)/2)}];
 }).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
}

export function modelRows(data, kind, now = Date.now()) {
  const generated = Date.parse(data.generatedAt || '');
  const stale = !Number.isFinite(generated) || generated > now || now - generated > 10 * 60_000;
  const probability = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  const blocked = kind === 'props' ? [] : (data.events || []).filter(event => event.available === false).map(event => ({
    ...event, forecastBlocked: true, productionEligible: false,
    away: event.matchup?.away?.name || 'Away team', home: event.matchup?.home?.name || 'Home team',
    label: 'Forecast unavailable', reason: event.reason || 'Required forecast inputs could not be verified.'
  }));
  return [...(kind === 'props' ? data.candidates || [] : data.markets || []), ...blocked]
    .filter(row => Date.parse(row.startsAt) > now)
    .map(row => {
      const weight = probability(row.independentContributionWeight);
      const marketOnly = row.probabilitySource === 'market_only' && weight === 0;
      const blend = row.probabilitySource === 'market_blend' && weight !== null && weight > 0;
      const blocked = row.forecastBlocked || row.forecastReadiness?.available === false;
      const model = blocked ? null : probability(kind === 'props' ? row.rawIndependentProbability : blend ? row.modelProbability : null);
      const probabilityLabel = kind === 'props' ? 'Independent model (unvalidated)' : blend ? 'Market + model blend' : 'Independent forecast';
      const probabilityNote = blocked ? 'Forecast unavailable: required inputs are unverified.'
        : kind === 'props' ? 'Independent research estimate. Accuracy validation has not authorized production use.'
        : marketOnly ? 'Market prices only; independent model contribution is 0%. This is not a validated model win rate.'
        : blend ? `${(weight * 100).toFixed(1)}% independent model contribution; the remainder comes from market prices. This blend is not cleared for production.`
        : 'Probability source is unverified; no model percentage is shown.';
      const matchingEvents=(data.events||[]).filter(event=>event.eventID===row.eventID&&event.eventID&&(!event.startsAt||Date.parse(event.startsAt)===Date.parse(row.startsAt)));
      const teamScoringContext=row.teamScoringContext??(kind!=='props'&&matchingEvents.length===1?matchingEvents[0].teamScoringContext:undefined);
      // Event starts and provider player/stat IDs bind display context. The
      // name-matched opportunity model is not a verified roster identity.
      const event=matchingEvents.length===1&&Date.parse(matchingEvents[0].startsAt)===Date.parse(row.startsAt)?matchingEvents[0]:null;
      const players=kind==='props'&&row.playerID&&row.statID?(event?.players||[]).filter(player=>player.prop?.playerID===row.playerID&&player.prop?.statID===row.statID):[];
      const player=players.length===1?players[0]:null;
      const matchup=row.matchup??event?.matchup,opportunity=row.opportunity??player?.opportunity;
      const rosterIdentity=player?propMatchupIdentity(row,event,player):null;
      const matchupIdentity=row.matchupIdentity??rosterIdentity;
      const identityConflict=rosterIdentity&&row.matchupIdentity&&(
        ['sport','eventID','playerID','teamId','opponentTeamId'].some(key=>row.matchupIdentity[key]!==rosterIdentity[key])
        ||Date.parse(row.matchupIdentity.startsAt)!==Date.parse(rosterIdentity.startsAt)
        ||row.matchupIdentity.position&&rosterIdentity.position&&row.matchupIdentity.position!==rosterIdentity.position);
      return {...row,...(matchup?{matchup}:{}),...(opportunity?{opportunity}:{}),...(matchupIdentity?{matchupIdentity}:{}),
        ...(identityConflict?{matchupIdentityStatus:'CONFLICT'}:{}),
        ...(teamScoringContext?{teamScoringContext}:{}), model, market: probability(row.marketFairProbability), probabilityLabel, probabilityNote, status: 'SHADOW', stale};
    }).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt));
}
export function marketLabel(row, kind) {
 if(kind==='props') return [row.playerName,row.statID?.replaceAll('_',' '),row.side,row.line].filter(v=>v!==null&&v!==undefined).join(' · ');
 const line=row.line===null||row.line===undefined?'Line unavailable':String(row.line);
 return [row.marketType,row.label,row.marketType==='moneyline'?null:line].filter(v=>v!==null&&v!==undefined).join(' · ');
}

const injuryEscape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const injuryTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))
  ?new Date(value).toLocaleString('en-US',{timeZone:'America/Chicago',timeZoneName:'short'}):'Not supplied';
const CBS_INJURY_URL='https://www.cbssports.com/nfl/injuries/';
// CBS supplies calendar dates, not publication timestamps. Validate and show
// the date literally so a UTC-midnight conversion cannot move it back a day.
function injuryDateOnly(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return 'Not supplied';
  const [year,month,day]=value.split('-').map(Number),leap=year%4===0&&(year%100!==0||year%400===0);
  const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
  return year>0&&month>=1&&month<=12&&day>=1&&day<=days[month-1]?value:'Not supplied';
}
const cbsSourceStatus=cbs=>cbs?.source==='CBS_SPORTS'&&cbs.status==='AVAILABLE'?'available'
  :cbs?.source==='CBS_SPORTS'&&cbs.status==='UNAVAILABLE'?'unavailable':'unverified';
const cbsReason=reason=>typeof reason==='string'&&reason.trim()?'<p>'+injuryEscape(reason.replaceAll('_',' ').toLowerCase())+'</p>':'';

function cbsInjuryReportHtml(cbs){
  if(!cbs||typeof cbs!=='object'||Array.isArray(cbs))return '';
  const status=cbsSourceStatus(cbs),comparisons=Array.isArray(cbs.comparisons)?cbs.comparisons.filter(row=>row&&typeof row==='object'&&!Array.isArray(row)):[];
  const source=cbs.sourceUrl===CBS_INJURY_URL?'<a href="'+CBS_INJURY_URL+'" target="_blank" rel="noopener noreferrer">CBS Sports NFL injury report</a>':'CBS Sports NFL injury report (source link unverified)';
  let description;
  if(status!=='available')description='<p>CBS supplemental report '+status+'.</p>';
  else if(!comparisons.length)description='<p>No matching CBS player report. A missing report does not confirm health or participation.</p>';
  else description=comparisons.map(row=>{
    const exact=row.gameBindingStatus==='EXACT_WEEK_OPPONENT';
    const binding=exact?'Exact week and opponent match.':row.gameBindingStatus==='CONTEXT_ONLY'?'Context only: exact week and opponent are unverified.':'Game binding unverified.';
    const comparison=!exact?'Statuses are not compared for this game.':row.comparison==='AGREE'?'Statuses agree.':row.comparison==='DIFFERENT'?'Status discrepancy: CBS and the primary report differ.':'Statuses are not comparable.';
    return '<div class="cbs-report-entry"><h4>'+injuryEscape(row.playerName||'Player name not supplied')+'</h4><p>CBS status: '+injuryEscape(row.cbsStatus||'Not supplied')+'<br>Primary report status: '+injuryEscape(row.primaryStatus||'No designation reported')+'</p><p>'+comparison+' '+binding+'</p><p>Source date: '+injuryEscape(injuryDateOnly(row.sourceUpdatedDate))+' (date only).</p>'+cbsReason(row.reason)+'</div>';
  }).join('');
  return '<section class="muted" aria-label="CBS supplemental injury report"><h3>CBS Sports supplemental report</h3>'+description+cbsReason(cbs.reason)+'<p>Source: '+source+'<br>Retrieved: '+injuryEscape(injuryTime(cbs.fetchedAt))+'<br>Exact publication time: not supplied.</p><p>Supplemental injury context. Final game participation remains unverified. No quantitative injury adjustment applied.</p></section>';
}

export function injurySourceSummary(evidence) {
  const status=evidence?.status==='AVAILABLE'?'available':evidence?.status==='UNAVAILABLE'?'unavailable':'unverified';
  const primary='Injury report feed: '+status+(Number.isInteger(evidence?.latestWeek)?' · latest reported week '+evidence.latestWeek:'')
    +' · File updated: '+injuryTime(evidence?.sourceUpdatedAt)+' · Retrieved: '+injuryTime(evidence?.fetchedAt)+'.';
  const cbs=evidence?.cbs;
  return primary+(!cbs?'':' CBS Sports supplemental feed: '+cbsSourceStatus(cbs)+' · Latest displayed date: '+injuryDateOnly(cbs.latestSourceUpdatedDate)+' (date only) · Retrieved: '+injuryTime(cbs.fetchedAt)+'. Exact publication time: not supplied.');
}

export function injuryReportHtml(evidence) {
  if(!evidence||evidence.source!=='nflverse_injuries')return '';
  const observed=evidence.status==='REPORT_OBSERVED',missing=evidence.status==='NO_MATCHING_REPORT';
  const description=observed
    ?'Game designation: '+injuryEscape(evidence.reportStatus||'No designation reported')+'<br>Practice: '+injuryEscape(evidence.practiceStatus||'Not reported')
    :missing?'No matching report. A missing row does not confirm health or participation.'
    :'Report unverified'+(evidence.reason?': '+injuryEscape(evidence.reason.replaceAll('_',' ').toLowerCase()):'')+'.';
  const safeUrl=typeof evidence.sourceUrl==='string'&&/^https:\/\/github\.com\/nflverse\/nflverse-data\/releases\/download\/injuries\/injuries_20\d{2}\.csv$/.test(evidence.sourceUrl);
  const source=safeUrl?'<a href="'+injuryEscape(evidence.sourceUrl)+'" target="_blank" rel="noopener noreferrer">nflverse injury/practice CSV</a>':'nflverse injury/practice CSV';
  return '<section class="muted" aria-label="Injury and practice report"><h3>Injury / practice report</h3><p>'+description+'</p><p>Source: '+source+'<br>File updated: '+injuryEscape(injuryTime(evidence.sourceUpdatedAt))+'<br>Retrieved: '+injuryEscape(injuryTime(evidence.fetchedAt))+'<br>Report publication time: not supplied.</p><p>Final inactives and game participation remain unverified. No quantitative injury adjustment applied.</p></section>'+cbsInjuryReportHtml(evidence.cbs);
}
