import {nbaPlayerEvidence} from './nba-player-evidence.js';

// Current source observations are separate from the still-unvalidated model.
// Confirming availability or a starter never authorizes a play.
const REQUIRED_EVIDENCE = Object.freeze([
 'PROJECTED_MINUTES_UNAVAILABLE',
 'MATCHUP_AND_ROLE_ADJUSTMENTS_UNVALIDATED',
 'PROP_CALIBRATION_UNVALIDATED'
]);

function readinessForPlayer(event, player, now, snapshot) {
 const binding=player.explanationBinding, startsAt=Date.parse(event.startsAt);
 const pregame=Number.isFinite(startsAt)&&startsAt>now;
 const identity=Boolean(binding?.contract==='sgo-event-roster-v1'&&
  binding.eventID===event.eventID&&binding.playerID===player.prop?.playerID&&
  typeof binding.playerID==='string'&&binding.playerID.length>0&&
  Date.parse(binding.startsAt)===startsAt&&
  [binding.teamId,binding.opponentTeamId].every(id=>typeof id==='string'&&id.endsWith('_NBA'))&&
  binding.teamId!==binding.opponentTeamId);
 const {availability,lineup,positionEvidence}=nbaPlayerEvidence(event,player,snapshot,now);
 const injuryReasons={AVAILABLE:null,STARTER_VERIFIED:null,OUT:'PLAYER_RULED_OUT',DOUBTFUL:'PLAYER_DOUBTFUL',QUESTIONABLE:'PLAYER_QUESTIONABLE',PROBABLE:'PLAYER_PROBABLE_NOT_CLEARED',NOT_LISTED:'PLAYER_NOT_LISTED_PARTICIPATION_UNCONFIRMED',NOT_SUBMITTED:'TEAM_REPORT_NOT_SUBMITTED',STALE:'OFFICIAL_AVAILABILITY_EVIDENCE_STALE',SOURCE_CONFLICT:'OFFICIAL_AVAILABILITY_SOURCE_CONFLICT',UNKNOWN:'PLAYER_INJURY_CLEARANCE_UNVERIFIED'};
 const injuryReason=Object.hasOwn(injuryReasons,availability.status)?injuryReasons[availability.status]:'PLAYER_INJURY_CLEARANCE_UNVERIFIED';
 const lineupReason=lineup.status==='CONFIRMED_STARTER'?null:lineup.status==='EXPECTED_STARTER'?'STARTER_CONFIRMATION_PENDING':lineup.status==='NOT_DUE'?'LINEUP_NOT_YET_DUE':lineup.status==='NOT_LISTED'?'PLAYER_STARTING_ROLE_UNVERIFIED':'ROTATION_UNCONFIRMED';
 const reasons=[...(!pregame?['PREGAME_EVENT_UNVERIFIED']:[]),...(!identity?['PLAYER_EVENT_IDENTITY_UNVERIFIED']:[]),...REQUIRED_EVIDENCE,...(lineupReason?[lineupReason]:[]),...(injuryReason?[injuryReason]:[])];
 const injuryText={AVAILABLE:'Official injury report: available.',STARTER_VERIFIED:'Verified starter; no conflicting designation in the current submitted injury report.',OUT:'Official injury report: out.',DOUBTFUL:'Official injury report: doubtful.',QUESTIONABLE:'Official injury report: questionable.',PROBABLE:'Official injury report: probable; clearance is pending.',NOT_LISTED:'Not listed on the submitted official injury report; participation is unconfirmed.',NOT_SUBMITTED:'The team has not submitted its injury report.',STALE:'Official injury evidence expired; a current report is needed.',SOURCE_CONFLICT:'Official injury and identity/lineup evidence conflict; verification is required.',UNKNOWN:'Current player injury status is unverified.'}[availability.status];
 const lineupText={CONFIRMED_STARTER:'Official starting role is confirmed.',EXPECTED_STARTER:'Listed as an expected starter; official confirmation is pending.',NOT_DUE:'Official starting lineup is not yet due.',NOT_LISTED:'The official feed does not establish this player’s starting role.',SOURCE_CONFLICT:'Official lineup identity is ambiguous.',UNKNOWN:'Current starting role is unverified.'}[lineup.status];
 return {
  contract:'nba-prop-readiness-v1',status:'AVOID_UNVERIFIED',
  evidenceCheckedAt:snapshot?.fetchedAt??null,
  identityStatus:identity?'PROVIDER_ROSTER_MATCHED':'UNVERIFIED',
  projectedMinutes:null,modelProbability:null,expectedValue:null,
  productionEligible:false,productionWeight:0,reasons,availability,lineup,positionEvidence,
  summary:(identity?'Provider roster identity is matched. ':'Player identity for this game is unverified. ')+
   `${injuryText} ${lineupText} The projected playing time is unavailable. Matchup and role adjustments and prop calibration remain unvalidated. No prop play is cleared.`
 };
}

function refinedPosition(player,evidence){
 const binding=player.explanationBinding,value=evidence?.position,current=binding?.position;
 if(!binding||!value)return binding;
 const compatible=!current||current==='G'&&['PG','SG'].includes(value)||current==='F'&&['SF','PF'].includes(value);
 return compatible?{...binding,position:value,positionSource:evidence.sourceName}:binding;
}
export function withNbaPropReadiness(body, now=Date.now(), snapshot=null) {
 const reasonCounts={};let evaluatedPlayerMarkets=0;
 const availabilityCounts={},lineupCounts={};
 const events=(body.events??[]).map(event=>{const checkedPlayers=new Map();return {...event,players:(event.players??[]).map(player=>{
  const key=JSON.stringify([player.prop?.playerID,player.prop?.playerName,player.prop?.identityStatus,player.explanationBinding]);
  if(!checkedPlayers.has(key))checkedPlayers.set(key,readinessForPlayer(event,player,now,snapshot));
  const propReadiness=checkedPlayers.get(key);
  evaluatedPlayerMarkets++;
  for(const reason of propReadiness.reasons)reasonCounts[reason]=(reasonCounts[reason]??0)+1;
  for(const [counts,status] of [[availabilityCounts,propReadiness.availability.status],[lineupCounts,propReadiness.lineup.status]])counts[status]=(counts[status]??0)+1;
  return {...player,explanationBinding:refinedPosition(player,propReadiness.positionEvidence),propReadiness};
 })};});
 return {...body,events,productionEligible:false,productionWeight:0,
  propReadiness:{contract:'nba-prop-readiness-summary-v1',status:'NOT_CLEARED',
   checkedAt:new Date(now).toISOString(),evaluatedPlayerMarkets,eligiblePlayerMarkets:0,reasonCounts,availabilityCounts,lineupCounts,
   productionEligible:false,productionWeight:0}};
}
