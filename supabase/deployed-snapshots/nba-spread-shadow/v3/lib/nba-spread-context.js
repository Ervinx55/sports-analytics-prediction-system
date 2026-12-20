import {teamRotation,rotationProjection} from './nba-spread-rotation.js';

const days=(game,previous)=>(Date.parse(game.date)-Date.parse(previous.date))/86400000;
// Approximate city centers in degrees. This measures schedule burden only.
const cities=new Map(Object.entries({
 Atlanta:[33.75,-84.39],Boston:[42.36,-71.06],Cleveland:[41.5,-81.69],
 'New Orleans':[29.95,-90.07],Chicago:[41.88,-87.63],Dallas:[32.78,-96.8],
 Denver:[39.74,-104.99],'San Francisco':[37.77,-122.42],Houston:[29.76,-95.37],
 'Los Angeles':[34.05,-118.24],Inglewood:[33.96,-118.35],Miami:[25.76,-80.19],
 Milwaukee:[43.04,-87.91],Minneapolis:[44.98,-93.27],Brooklyn:[40.68,-73.98],
 'New York':[40.75,-73.99],Orlando:[28.54,-81.38],Indianapolis:[39.77,-86.16],
 Philadelphia:[39.95,-75.16],Phoenix:[33.45,-112.07],Portland:[45.52,-122.68],
 Sacramento:[38.58,-121.49],'San Antonio':[29.42,-98.49],'Oklahoma City':[35.47,-97.52],
 Toronto:[43.65,-79.38],'Salt Lake City':[40.76,-111.89],Memphis:[35.15,-90.05],
 Washington:[38.9,-77.04],Detroit:[42.33,-83.05],Charlotte:[35.23,-80.84],
 Austin:[30.27,-97.74],'Las Vegas':[36.17,-115.14],Paris:[48.86,2.35],
 'Mexico City':[19.43,-99.13],'Mexico City, Mexico':[19.43,-99.13],
 London:[51.51,-.13],Berlin:[52.52,13.4],Manchester:[53.48,-2.24]
}));
export function travel(game,last){
 const a=cities.get(last?.city),b=cities.get(game.city);
 if(!a||!b||!(days(game,last)>0))return null;
 const rad=Math.PI/180;
 const h=Math.sin((a[0]-b[0])*rad/2)**2+
  Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((a[1]-b[1])*rad/2)**2;
 const miles=7918*Math.asin(Math.sqrt(Math.min(1,h)));
 return miles/1000*({1:1,2:.5,3:.25}[days(game,last)]??0);
}

// Prior 365 days across teams, exponentially discounted. Blend individual
// production and on-court scoring margin relative to the team's full game.
export function playerRatings(game,history,ids){
 const out=new Map([...ids].map(id=>[id,{min:0,score:0,relative:0}]));
 for(const g of history){
  const age=days(game,g);
  if(g.id===game.id||!(age>0&&age<=365))continue;
  const weight=2**(-age/180);
  for(const team of [g.home,g.away]){
   const box=g.teams[team];
   const minutes=box.reduce((s,p)=>s+p.minutes,0);
   const margin=box.reduce((s,p)=>s+p.pm,0)/5;
   for(const p of box){
    const a=out.get(p.id);
    if(!a)continue;
    a.min+=p.minutes*weight;
    a.score+=(p.impact-.3*p.minutes)*weight;
    a.relative+=(p.pm-margin*5*p.minutes/minutes)*weight;
   }
  }
 }
 return new Map([...out].map(([id,a])=>[id,48*(a.score/(a.min+300)+.5*a.relative/(a.min+1200))]));
}

function profile(games,team,defense){
 const totals={pts:0,poss:0,fga:0,fgm:0,threeA:0,threeM:0,ftm:0,tov:0,orb:0,drb:0};
 for(const g of games){
  const opponent=g.home===team?g.away:g.home;
  const line=g.stats[defense?opponent:team];
  for(const key of Object.keys(totals))totals[key]+=line[key];
 }
 const {pts,poss,fga,fgm,threeA,threeM,ftm}=totals;
 return {eff:100*pts/poss,shots:100*fga/poss,mix:threeA/fga,
  two:(fgm-threeM)/(fga-threeA),three:threeM/threeA,ft:100*ftm/poss};
}

// Combine offensive shot selection with the opponent's allowed shot profile.
export function matchup(off,def){
 const mix=.7*off.mix+.3*def.mix;
 const perShot=(1-mix)*(off.two+def.two)+1.5*mix*(off.three+def.three);
 return (off.shots+def.shots)/2*perShot+(off.ft+def.ft)/2;
}

export function contextFeatures(game,history){
 const prior=history.filter(g=>g.id!==game.id&&days(game,g)>0&&days(game,g)<=365);
 if(new Set(prior.map(g=>g.id)).size!==prior.length)throw Error('Duplicate history');
 const sides=[game.home,game.away].map(team=>{
  const games=prior.filter(g=>g.season===game.season&&days(game,g)<=63&&(g.home===team||g.away===team))
   .sort((a,b)=>b.date.localeCompare(a.date));
  if(games.length<4)return null;
  return {rotation:teamRotation(game,team,games)?.rotation,travel:travel(game,games[0]),
   off:profile(games,team,false),def:profile(games,team,true)};
 });
 const [h,a]=sides;
 if(!h||!a)throw Error('Missing schedule history');
 let level=0,change=0;
 if(h.rotation&&a.rotation){
  const ids=new Set([...h.rotation,...a.rotation].map(p=>p.id));
  const ratings=playerRatings(game,prior,ids);
  for(const [side,sign] of [[h,1],[a,-1]]){
   for(const p of side.rotation){
    const rating=ratings.get(p.id);
    level+=sign*p.minutes*rating/48;
    change+=sign*(p.minutes-p.average)*rating/48;
   }
  }
 }
 const efficiency=(h.off.eff+a.def.eff-a.off.eff-h.def.eff)/2;
 const style=matchup(h.off,a.def)-matchup(a.off,h.def)-efficiency;
 const fatigue=h.travel===null||a.travel===null?0:a.travel-h.travel;
 const features=[level,change,efficiency,style,fatigue];
 if(!features.every(Number.isFinite))throw Error('Invalid context');
 return features;
}

// Frozen 2021-24 residual fits. Single-factor estimates are separate fits,
// not contributions to the joint model.
export function contextProjection(x,z,context){
 const base=rotationProjection(x,z);
 if(!base||!Array.isArray(context)||context.length!==5||!context.every(Number.isFinite))return null;
 const [level,change,eff,style,travel]=context;
 const adjustments={
  impact:.236263*level-.205534*change,
  matchup:-.361797*eff+2.35676*style,
  travel:.313038*travel
 };
 const margin=base.margin+adjustments.impact+adjustments.matchup+adjustments.travel;
 return {control:base.margin,adjustments,margin,homeSpread:-margin,productionEligible:false,
  impactOnly:base.margin+.094855*level-.076592*change,
  matchupOnly:base.margin-.049114*eff+2.637188*style,
  travelOnly:base.margin+.391261*travel};
}
