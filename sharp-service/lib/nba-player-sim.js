// Independent shadow simulation, conditional on playing. No odds or results needed.
const teamNames=('ATLANTA_HAWKS BOSTON_CELTICS CLEVELAND_CAVALIERS NEW_ORLEANS_PELICANS CHICAGO_BULLS '+
 'DALLAS_MAVERICKS DENVER_NUGGETS GOLDEN_STATE_WARRIORS HOUSTON_ROCKETS LA_CLIPPERS LOS_ANGELES_LAKERS '+
 'MIAMI_HEAT MILWAUKEE_BUCKS MINNESOTA_TIMBERWOLVES BROOKLYN_NETS NEW_YORK_KNICKS ORLANDO_MAGIC '+
 'INDIANA_PACERS PHILADELPHIA_76ERS PHOENIX_SUNS PORTLAND_TRAIL_BLAZERS SACRAMENTO_KINGS SAN_ANTONIO_SPURS '+
 'OKLAHOMA_CITY_THUNDER TORONTO_RAPTORS UTAH_JAZZ MEMPHIS_GRIZZLIES WASHINGTON_WIZARDS DETROIT_PISTONS CHARLOTTE_HORNETS').split(' ');
const teams=new Map(teamNames.map((n,i)=>[n+'_NBA',String(1610612737+i)]));
const aliases={airiousbailey:'acebailey',alexandresarr:'alexsarr',cflagg:'cooperflagg',ronholland:'ronaldholland'};
function name(s){
 const k=s.replace(/_[0-9]+_NBA$/,'').normalize('NFD').toLowerCase().replace(/[^a-z]/g,'').replace(/(jr|iii|ii|sr)$/,'');
 return aliases[k]||k;
}
const sum=(a,f)=>a.reduce((n,r)=>n+f(r),0);
const mean=(a,f)=>sum(a,f)/a.length;
const bound=(x,a,b)=>Math.max(a,Math.min(b,x));
const hour=3600000;

export function indexSeason(data){
 const games=new Map(data.schedule.map(g=>[g.game_id,{...g,boxes:new Map(),players:[],reports:[]}]));
 const names=new Map();
 for(const p of data.player_seasons){
  const k=name(p.name);
  names.set(k,[...(names.get(k)||[]),p.player_id]);
 }
 for(const t of data.team_game_logs)games.get(t.game_id)?.boxes.set(t.team_id,t);
 for(const p of data.player_game_logs)if(p.mp>0)games.get(p.game_id)?.players.push(p);
 for(const i of data.injury_report)games.get(i.game_id)?.reports.push(i);
 return {games:[...games.values()].sort((a,b)=>b.tip-a.tip),names};
}
function teamReport(g,team,at){
 const rows=g.reports.filter(r=>r.team_id===team&&r.stamp<=at);
 const stamp=Math.max(...rows.map(r=>r.stamp));
 if(!Number.isFinite(stamp)||at-stamp>24*hour)return new Map();
 return new Map(rows.filter(r=>r.stamp===stamp).map(r=>[r.player_id,r.status]));
}
export function context(index,r){
 const team=teams.get(r.team),opp=teams.get(r.opponent);
 if(!team||!opp||opp===team||!Number.isFinite(r.issued)||!(r.tip>r.issued)||!r.player)return null;
 const target=index.games.filter(g=>g.tip===r.tip&&[team,opp].every(t=>[g.home_team_id,g.away_team_id].includes(t)));
 if(target.length!==1)return null;
 const g=target[0],history=t=>index.games.filter(h=>h.tip<=r.issued-8*hour&&h.boxes.size===2&&h.boxes.has(t)).slice(0,12);
 const own=history(team),other=history(opp);
 if(Math.min(own.length,other.length)<5)return null;
 const ids=(index.names.get(name(r.player))||[]).filter(id=>own.some(h=>h.players.some(p=>p.team_id===team&&p.player_id===id)));
 if(ids.length!==1)return null;
 const id=ids[0],report=teamReport(g,team,r.issued);
 if(report.get(id)==='Out'||String(r.availability).toUpperCase()==='OUT')return null;
 const logs=own.flatMap(h=>h.players.filter(p=>p.team_id===team&&p.player_id===id)).slice(0,10);
 if(logs.length<4||new Set(logs.map(p=>p.game_id)).size!==logs.length)return null;
 const total=k=>sum(logs,p=>p[k]),mp=total('mp'),poss=total('poss');
 if(!(poss>0&&mp>0))return null;
 const shots=total('fga'),three=total('fg3a'),ft=total('fta');
 const avg=mp/logs.length;
 const minutes=Number.isFinite(r.mins)&&r.mins>0?r.mins:avg;
 const margin=(games,t)=>mean(games,h=>h.boxes.get(t).pts-[...h.boxes.values()].find(b=>b.team_id!==t).pts);
 const pace=(mean(own,h=>h.boxes.get(team).pace)+mean(other,h=>h.boxes.get(opp).pace))/2;
 const missed=(games,t)=>mean(games,h=>{const b=h.boxes.get(t);return (b.fga-b.fgm)/b.poss;});
 const ownMiss=missed(own,team),oppMiss=missed(other,opp);
 const allowed=mean(other,h=>{
  const a=[...h.boxes.values()].find(b=>b.team_id!==opp);
  return a.fgm/a.fga;
 });
 const teamFG=mean(own,h=>h.boxes.get(team).fgm/h.boxes.get(team).fga);
 const conversion=bound((teamFG+allowed)/2,.35,.6);
 const shotAdjust=bound((allowed-.47)*.4,-.04,.04);
 // Measure absent workload relative to recent team games, so sustained absences fade out.
 const recent=own.slice(0,6),mates=recent.flatMap(h=>h.players.filter(p=>p.team_id===team&&p.player_id!==id));
 const absent=mates.filter(p=>report.get(p.player_id)==='Out');
 const missingMinutes=sum(absent,p=>p.mp)/recent.length;
 const missingUsage=sum(absent,p=>p.fga+.44*p.fta+p.tov)/(115*recent.length);
 const historicalMisses=sum(logs,p=>{
  const h=own.find(g=>g.game_id===p.game_id);
  return p.poss*sum([...h.boxes.values()],b=>(b.fga-b.fgm)/b.poss);
 });
 const chanceRate=total('reb')/(Math.max(1,historicalMisses)*.6);
 return {game:g.game_id,id,team,minutes,sd:bound(Math.sqrt(mean(logs,p=>(p.mp-avg)**2)),3,8),
  pace,margin:.55*(margin(own,team)-margin(other,opp))+(g.home_team_id===team?2:-2),
  report:report.size>0,missingMinutes,missingUsage,
  shotRate:shots/poss,threeShare:(three+2)/(shots+5),ftRate:ft/poss,
  two:bound((total('fgm')-total('fg3m')+16.2)/(shots-three+30)+shotAdjust,.25,.82),
  three:bound((total('fg3m')+14.4)/(three+40)+shotAdjust,.12,.58),
  free:(total('ftm')+15.6)/(ft+20),
  potentialRate:total('ast')/(poss*teamFG),conversion,
  missRate:ownMiss+oppMiss,chanceRate:bound(chanceRate,0,.85)};
}

function random(seed){
 let n=2166136261;
 for(const c of seed)n=Math.imul(n^c.charCodeAt(0),16777619);
 return ()=>{n=(Math.imul(1664525,n)+1013904223)>>>0;return (n+.5)/4294967296;};
}
export function simulate(c,draws=5000){
 if(!c||!Number.isInteger(draws)||draws<100||draws>100000)throw Error('Invalid simulation request');
 const u=random(c.game+'|'+c.id),normal=()=>Math.sqrt(-2*Math.log(u()))*Math.cos(2*Math.PI*u());
 const binomial=(n,p)=>{let hits=0;for(let j=0;j<n;j++)if(u()<p)hits++;return hits;};
 const poisson=rate=>{let p=1,n=0;const end=Math.exp(-bound(rate,0,60));while(p>end){p*=u();n++;}return Math.max(0,n-1);};
 const hist={points:[],rebounds:[],assists:[]};
 let blowouts=0,minutes=0;
 for(let i=0;i<draws;i++){
  const blowout=Math.abs(c.margin+13*normal())>=18;
  if(blowout)blowouts++;
  const mp=bound(c.minutes+c.sd*normal()+Math.min(4,c.missingMinutes*.05)+(blowout?(c.minutes>=28?-4:2):0),1,46);
  minutes+=mp;
  const possessions=Math.round(bound(c.pace+5*normal(),80,125)*mp/48);
  const role=1+Math.min(.16,.5*c.missingUsage);
  const attempts=binomial(possessions,bound(c.shotRate*role*(1+.12*normal()),0,.65));
  const threes=binomial(attempts,c.threeShare);
  const trips=poisson(possessions*c.ftRate*role/2);
  const points=2*binomial(attempts-threes,c.two)+3*binomial(threes,c.three)+binomial(2*trips,c.free);
  const potentials=binomial(possessions-attempts,bound(c.potentialRate*role/Math.max(.35,1-c.shotRate),0,1));
  const assists=binomial(potentials,c.conversion);
  const misses=binomial(2*possessions,c.missRate/2);
  const rebounds=binomial(binomial(misses,c.chanceRate),.6);
  for(const [key,value] of Object.entries({points,rebounds,assists}))hist[key][value]=(hist[key][value]||0)+1;
 }
 return {hist,draws,blowout:blowouts/draws,minutes:minutes/draws,productionEligible:false};
}
export function project(sim,stat,side,line){
 const counts=sim.hist[stat];
 if(!Array.isArray(counts)||!['OVER','UNDER'].includes(side)||line%1!==.5)throw Error('Unsupported line');
 const over=counts.reduce((s,n,i)=>s+(i>line?n:0),0)/sim.draws;
 return {mean:counts.reduce((s,n,i)=>s+n*i,0)/sim.draws,probability:side==='OVER'?over:1-over,productionEligible:false};
}
