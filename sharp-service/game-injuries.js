// Include report-only absences without inventing a minutes adjustment.
export function appendGameInjuries(parent,availability,add){
 if(!availability?.players?.length)return;
 const panel=add(parent,'section',undefined,'game-injuries');
 add(panel,'h3','Injuries & availability');
 const list=add(panel,'ul');
 for(const status of ['Out','Doubtful','Questionable','Probable']){
  for(const player of availability.players.filter(p=>p.status===status)){
   const {name,team,reason,portraitId}=player;
   const item=add(list,'li');
   const avatar=add(item,'span',name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join(''),'injury-avatar');
   avatar.setAttribute('aria-hidden','true');
   if(typeof portraitId==='string'&&/^[1-9]\d{0,19}$/.test(portraitId)){
    const photo=add(avatar,'img');
    photo.alt='';
    photo.width=photo.height=44;
    photo.referrerPolicy='no-referrer';
    photo.onerror=()=>photo.remove();
    photo.src='https://a.espncdn.com/i/headshots/nba/players/full/'+portraitId+'.png';
   }
   const info=add(item,'div');
   add(info,'strong',name);
   const meta=add(info,'div',team+' · ','injury-meta');
   add(meta,'span',status,'injury-'+status);
   if(player.outsideRotation)add(info,'div','Outside recent rotation sample','injury-reason');
   if(reason)add(info,'div',reason,'injury-reason');
  }
 }
 if(availability.players.some(p=>!p.outsideRotation&&p.status!=='Out'))
  add(panel,'p','Unresolved rotation minutes assume participation. Players outside the sample receive no projected minutes.');
 add(panel,'small',availability.incomplete?'Incomplete NBA report · No adjustment for unknown statuses.':'NBA injury report checked');
}

export function estimateSummary(row,why){
 if(!row.nbaLineEstimate||!row.availability?.players?.length||!row.rotationNote)return why;
 return why.replace(row.rotationNote,'Pace & projected minutes');
}
