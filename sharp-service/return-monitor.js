// Reports apply only to the named player on the same team before game time.
// A delisting, practice participation or starting role never establishes volume.
const clean=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const et=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:true,weekday:'long'});
const parts=t=>Object.fromEntries(et.formatToParts(t).map(p=>[p.type,p.value]));
const sameDay=(a,b)=>a.year===b.year&&a.month===b.month&&a.day===b.day;
const club=s=>clean(s).replace('losangelesclippers','laclippers');
const ageOk=(at,now,max)=>Number.isFinite(at)&&at<=now&&now-at<=max;
const minute=60000;
export function officialRows(report,now){
 const at=Date.parse(report?.publishedAt),read=Date.parse(report?.retrievedAt);
 if(!ageOk(at,now,90*minute)||!ageOk(read,now,10*minute)||at>read||
 !/^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_[\w.-]+\.pdf$/.test(report?.url)||
 !/^[a-f0-9]{64}$/.test(report.sha256)||!Array.isArray(report.rows))return [];
 return report.rows.flatMap(r=>{
  const names=r.player?.split(',');
  if(r.submission!=='SUBMITTED'||names?.length!==2||!['Available','Questionable','Out','Doubtful','Probable'].includes(r.status))return [];
  return [{...r,player:names[1].trim()+' '+names[0].trim(),reportedAt:at,official:true}];
 });
}
export function workload(note,sport){
 if(typeof note!=='string'||/\b(may|might|could|likely|possibly|expected|expects|projected|unlikely|unclear|previously|last game|yesterday|if|should|would|estimated|around|roughly)\b/i.test(note))return;
 if(/\b(?:will play without|has no|will have no|won't have a|cleared without) (?:a )?(?:minutes?|snap|pitch|workload) (?:limit|restriction|count|cap)\b/i.test(note))return {full:true};
 if(/\b(?:no|not|won't|isn't|was|had|played|logged)\b/i.test(note))return;
 const unit={NBA:'minutes?',NFL:'snaps?',NCAAF:'snaps?',MLB:'pitches',NHL:'minutes?'}[sport];
 if(!unit)return;
 const range=note.match(new RegExp('(?:will (?:play|throw|be limited to)|is limited to|is capped at|limit of) (\\d{1,3})(?:(?:[-–]| to )(\\d{1,3}))? (?:'+unit+')\\b','i'));
 const limit=note.match(/(?:will be on|has|is on) (?:a )?(\d{1,3})[- ](minute|pitch|snap) (?:limit|restriction|count|cap)\b/i);
 const match=range??(limit&&{NBA:'minute',NFL:'snap',NCAAF:'snap',MLB:'pitch',NHL:'minute'}[sport]===limit[2].toLowerCase()?[null,limit[1]]:null);
 if(!match)return;
 const low=+match[1],high=+(match[2]??low);
 if(low<1||low>high||high>{NBA:48,NFL:100,NCAAF:120,MLB:140,NHL:60}[sport])return;
 return {low,high,cap:!range||!/will (play|throw) /i.test(note)};
}

export function monitorIndex(sport,feed,report,now=Date.now()){
 const official=sport==='NBA'?officialRows(report,now):[];
 const recent=feed?.sport===sport&&ageOk(feed.asOf,now,120000)&&Array.isArray(feed.rows)?
  feed.rows.filter(r=>ageOk(r.reportedAt,now,48*3600000)):[];
 const byName=new Map();
 for(const r of [...recent,...official]){
  const key=clean(r.player);
  if(!byName.has(key))byName.set(key,[]);
  byName.get(key).push(r);
 }
 return {sport,official,recent,byName,checked:now};
}
export function statusFor(row,index,now=Date.now()){
 const start=Date.parse(row.startsAt);
 if(!index||index.sport!==row.sport||row.kind==='games'||!ageOk(index.checked,now,120000)||
    !(start>now&&start-now<=24*3600000)||row.matchupIdentityStatus==='CONFLICT')return;
 const items=index.byName.get(clean(row.player));
 if(!items)return;
 const team=row.historyMatch?.rosterTeam||row.historyMatch?.team||row.workloadSample?.team||row.verifiedTeam||row.matchupIdentity?.teamId?.replace(/_(NBA|NFL)$/,'');
 const athlete=row.historyMatch?.athlete||row.espnPlayerID;
 const teams=[row.home,row.away].map(club);
 const date=parts(start),candidates=items.filter(r=>{
  if(!teams.includes(club(r.team))||team&&club(team)!==club(r.team)||athlete&&r.athlete&&athlete!==r.athlete)return false;
  if(r.official)return r.gameDate===date.month+'/'+date.day+'/'+date.year&&
   r.gameTime.replace(/\s/g,'')===date.hour+':'+date.minute+'(ET)'&&ageOk(r.reportedAt,now,90*minute);
  return ageOk(r.reportedAt,now,24*3600000);
 });
 if(!candidates.length)return;
 if(new Set(candidates.map(r=>r.athlete).filter(Boolean)).size>1)return {hold:true,label:'Ambiguous player identity'};
 const officials=candidates.filter(r=>r.official).sort((a,b)=>b.reportedAt-a.reportedAt);
 if(new Set(candidates.map(r=>club(r.team))).size!==1||officials.length>1&&officials[0].reportedAt===officials[1].reportedAt)return {hold:true,label:'Conflicting injury reports'};
 const news=candidates.filter(r=>!r.official).sort((a,b)=>b.reportedAt-a.reportedAt)[0];
 const note=news?.note??'';
 const explicitDay=note.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i)?.[1];
 if(!officials.length&&explicitDay&&clean(explicitDay)!==clean(date.weekday)&&!['Injured Reserve','Suspended'].includes(news.status))return;
 const bound=news&&(explicitDay?clean(explicitDay)===clean(date.weekday):sameDay(parts(news.reportedAt),date)&&/\b(today|tonight)\b/i.test(note));
 const risk=bound&&/\b(ruled out|inactive|won't play|will not play|will miss)\b/i.test(note);
 const record=officials[0]??news;
 if(!record)return;
 const source=record.official?'NBA official':'ESPN';
 const status=record.status.toLowerCase();
 const unavailable=['out','injured reserve','doubtful','suspended','inactive'].includes(status);
 const conflict=risk&&news.reportedAt>=record.reportedAt&&!unavailable;
 const hold=unavailable||conflict;
 const active=!hold&&(record.official?status==='available':bound&&/\b(is active|will play|is available|cleared to play)\b/i.test(note)&&!/(?:not |likely |expected |questionable|if |could )/i.test(note));
 const volume=bound&&!hold&&team&&news.athlete&&(!athlete||news.athlete===athlete)?workload(note,row.sport):undefined;
 const limited=bound&&!volume&&!/without (?:a )?|no (?:minutes?|snap|pitch)|won't have/i.test(note)&&/\b(pitch count|minutes? restriction|snap count|limited workload|minutes? limit)\b/i.test(note);
 return {hold,active,volume,limited,official:!!record.official,reportedAt:record.reportedAt,
  label:conflict?'Conflicting availability reports':source+' · '+(active?'Available':record.status==='Active'?'On roster':record.status)};
}

export function createReturnMonitor({read=fetch,clock=Date.now,onChange}){
 let sport,current,next=0,request;
 return {get index(){return current;},async check(league){
  if(!['NBA','NFL','MLB','NHL','NCAAF'].includes(league))return;
  if(league===sport&&(request||clock()<next))return;
  if(league!==sport){request?.abort();current=null;sport=league;}
  const controller=request=new AbortController(),started=clock();
  const get=async url=>{try{
   const res=await read(url,{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])});
   return res.ok?await res.json():null;
  }catch{return null;}};
  const [feed,report]=await Promise.all([get('/api/providerstatus?returns='+league),league==='NBA'?get('/api/nbaavailability'):null]);
  if(request!==controller)return;
  request=null;next=started+30000;
  const previous=current;
  current=monitorIndex(league,feed,report,clock());
  // Do not silently lift a restriction if the next fetch fails or drops a player.
  if(previous)for(const [name,items] of previous.byName){
   const fresh=current.byName.get(name)??[];
   const retained=items.filter(r=>ageOk(r.reportedAt,clock(),r.official?90*minute:24*3600000)&&
    !fresh.some(x=>club(x.team)===club(r.team)&&!!x.official===!!r.official&&x.reportedAt>=r.reportedAt));
   if(retained.length)current.byName.set(name,[...fresh,...retained]);
  }
  onChange(current);
 }};
}

// Re-use observed production at comparable workloads. A reported cap
// truncates opportunity, it is not a guarantee of playing that many minutes.
export function adjustedReturn(row,report,now=Date.now()){
 if(!report)return row;
 const apply=(label,model,reason)=>({...row,model,returnLabel:label,reason,liveStatus:report.label,
  productionEligible:false,productionWeight:0,status:model==null?'QUOTE ONLY':'SHADOW'});
 const block=reason=>apply(null,null,reason);
 if(report.hold)return block(report.label+' · Projection withheld');
 if(row.available!==true||row.quoteConflict||row.freshness!=='CURRENT')return row;
 const volume=report.volume;
 if(report.limited)return block('Workload restriction reported without a reliable amount');
 const pending=report.active?'Workload unconfirmed':'Participation unconfirmed';
 if(!volume)return {...row,liveStatus:report.label+' · '+pending};
 if(!report.active&&row.propReadiness?.availability?.status==='QUESTIONABLE')return block('Participation pending');
 const unit=row.sport==='NBA'?'min':'snaps';
 if(!['NBA','NFL'].includes(row.sport))return row;
 const sample=row.workloadSample??{units:row.historyMatch?.minutesPlayed,values:row.playerSample};
 const {units,values}=sample;
 if(volume.full&&row.model!=null&&!row.returnLabel&&!row.historyMatch?.season)return {...row,liveStatus:report.label+' · No restriction reported'};
 if(row.historyMatch?.asOf&&(!ageOk(row.historyMatch.asOf,now,300000)&&!row.workloadSample)||
    !Array.isArray(units)||!Array.isArray(values)||units.length!==values.length||units.length<6||
    !units.every(v=>Number.isFinite(v)&&v>0)||!values.every(Number.isFinite)||row.period!=='game'||
    !['OVER','UNDER'].includes(row.side)||row.line%1!==.5||row.lineType!=='MAIN'||
    ['OUT','DOUBTFUL','SOURCE_CONFLICT'].includes(row.propReadiness?.availability?.status)||
    row.propReadiness?.lineup?.status==='SOURCE_CONFLICT')return block('New workload report · Insufficient matching game data');
 const plan=volume.full?'No restriction':(volume.cap?'Up to ':'')+volume.low+(volume.high!==volume.low?'–'+volume.high:'')+' '+unit;
 const hits=values.filter((v,i)=>{
  const load=volume.full?units[i]:volume.cap?Math.min(units[i],volume.high):(volume.low+volume.high)/2;
  const estimate=v*load/units[i];
  return row.side==='OVER'?estimate>row.line:estimate<=row.line;
 }).length;
 const probability=(hits+1)/(units.length+2);
 return apply('Return scenario · '+plan+' if active',probability,report.label+' · '+plan+
  '. Experimental linear workload scaling over '+units.length+' games, smoothed with one win and one loss. Reported limits can change. Research only.');
}
