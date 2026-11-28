import {getMatchupTeams,getTeamIdentity} from './team-identity.js';

export function reviewedRisk(note){
 if(typeof note!=='string')return null;
 const match=note.match(/(?:^|[.!?]\s+)risk:\s+(.+?)(?:(?<=[.!?])\s+(?=[A-Z])|$)/i);
 return match?.[1]?.trim()||null;
}

export function reviewedPlayerTeam(pick){
 if(!pick?.sport||!pick.playerId)return null;
 const candidates=[pick.explanationBinding,pick.matchupIdentity,pick.context?.matchupIdentity,pick.reviewedTeamBinding];
 const matchup=getMatchupTeams(pick.matchup);
 const teams=matchup?[getTeamIdentity(pick.sport,matchup.away).canonicalName,getTeamIdentity(pick.sport,matchup.home).canonicalName]:[];
 const bindings=candidates.filter(b=>['sgo-event-roster-v1','edge-matchup-identity-v1'].includes(b?.contract)
  &&(!b.sport||b.sport===pick.sport)&&b.eventID===pick.eventId&&b.playerID===pick.playerId
  &&Number.isFinite(Date.parse(b.startsAt))&&Date.parse(b.startsAt)===Date.parse(pick.startsAt));
 const ids=new Set(bindings.map(b=>b.teamId));
 if(ids.size!==1)return null;
 const binding=bindings[0],own=getTeamIdentity(pick.sport,{id:binding.teamId}),other=getTeamIdentity(pick.sport,{id:binding.opponentTeamId});
 return teams.length===2&&own.canonicalName&&other.canonicalName&&own.canonicalName!==other.canonicalName&&teams.includes(own.canonicalName)&&teams.includes(other.canonicalName)?own:null;
}

export function appendReviewedPlayerTeam(parent,identity){
 if(!identity)return;
 const doc=parent.ownerDocument;
 if(!doc)return;
 const badge=doc.createElement('span');badge.className='ink-player-team';
 badge.setAttribute('aria-label',identity.canonicalName);badge.title=identity.canonicalName;
 if(identity.logoSrc){
  const img=doc.createElement('img');img.alt='';img.src=identity.logoSrc;img.loading='lazy';
  img.onerror=()=>img.remove();badge.append(img);
 }
 const text=doc.createElement('span');text.textContent=identity.abbreviation;badge.append(text);
 parent.append(badge);
}
