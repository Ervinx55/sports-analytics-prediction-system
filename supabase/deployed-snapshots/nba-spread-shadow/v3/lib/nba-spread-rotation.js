import {spreadProjection} from './nba-spread.js';

const sum=(players,fn)=>players.reduce((s,p,i)=>s+fn(p,i),0);
const day=86400000;
const availability=new Map([['Out',0],['Doubtful',.15],['Questionable',.5],['Probable',.9],['Available',1]]);

// Same five-game decay and 40-minute cap as the tempo model. Redistribute
// minutes to the remaining rotation, never to a player listed as out.
function allocate(players,weight){
 let pool=players.filter(p=>p[weight]>0),left=240;
 const minutes=new Map(players.map(p=>[p.id,0]));
 while(left>0&&pool.length){
  const scale=left/sum(pool,p=>p[weight]);
  const capped=pool.filter(p=>p[weight]*scale>40);
  if(!capped.length){
   for(const p of pool)minutes.set(p.id,p[weight]*scale);
   left=0;
  }else{
   for(const p of capped){minutes.set(p.id,40);left-=40;}
   pool=pool.filter(p=>!capped.includes(p));
  }
 }
 return left===0?minutes:null;
}

export function teamRotation(game,team,history){
 const report=game.reports?.[team];
 const age=Date.parse(game.start)-Date.parse(game.published);
 if(!(age>0&&age<=4*3600000)||!report||!Object.keys(report).length||
    Object.values(report).some(s=>!availability.has(s)))return null;
 const prior=history.filter(g=>g.season===game.season&&g.id!==game.id&&g.teams?.[team]&&
   g.date<game.date&&Date.parse(game.date)-Date.parse(g.date)<=63*day)
   .sort((a,b)=>b.date.localeCompare(a.date));
 if(prior.filter(g=>Date.parse(game.date)-Date.parse(g.date)<=21*day).length<4||
   new Set(prior.map(g=>g.id)).size!==prior.length)return null;
 const stats=new Map();
 for(const [i,g] of prior.entries()){
  const box=g.teams[team],mins=sum(box,p=>p.minutes);
  if(!(mins>=235&&mins<=395)||new Set(box.map(p=>p.id)).size!==box.length)return null;
  const teamMargin=sum(box,p=>p.pm)/5;
  for(const p of box){
   if(!p.id||![p.minutes,p.impact,p.pm].every(Number.isFinite)||p.minutes<0)return null;
   if(!stats.has(p.id))stats.set(p.id,{id:p.id,min:0,impact:0,pm:0,recent:0,played:0});
   const a=stats.get(p.id);
   const m=p.minutes*240/mins;
   a.min+=m;a.impact+=p.impact*240/mins;a.pm+=p.pm-teamMargin*m/48;
   if(m>0)a.played++;
   if(i<5)a.recent+=m*.75**i;
  }
 }
 const players=[...stats.values()];
 const decay=sum(prior.slice(0,5),(_,i)=>.75**i);
 for(const p of players){
  p.recent/=decay;
  p.average=p.min/prior.length;
  p.status=report[p.id]??'Unlisted';
  // Explicit returns can restore minutes even after five missed games.
  const role=p.played>=3&&p.status!=='Unlisted'?Math.max(p.recent,p.min/p.played):p.recent;
  p.adjusted=role*(availability.get(p.status)??1);
 }
 const normal=allocate(players,'recent'),active=allocate(players,'adjusted');
 if(!normal||!active)return null;
 const rotation=players.map(p=>({...p,normal:normal.get(p.id),minutes:active.get(p.id)}));
 // Shrink per-minute production and team-relative plus/minus for small samples.
 const delta=(a,b)=>[
  sum(rotation,p=>(p[a]-p[b])*(p.impact-.3*p.min)/(p.min+120)),
  sum(rotation,p=>(p[a]-p[b])*p.pm/(p.min+400))
 ];
 return {rotation,features:[...delta('normal','average'),...delta('minutes','normal')]};
}

export function rotationFeatures(game,history){
 const home=teamRotation(game,game.home,history),away=teamRotation(game,game.away,history);
 return home&&away?home.features.map((v,i)=>v-away.features[i]):null;
}

// Frozen on 2021-22 through 2023-24. The two-feature fit is an ablation.
export function rotationProjection(x,z){
 const base=spreadProjection(x);
 if(!base)return null;
 const covered=Array.isArray(z)&&z.length===4&&z.every(Number.isFinite);
 const [a,b,c,d]=covered?z:[0,0,0,0];
 const rotation=.33794*a+.05151*b,availability=.32137*c+.05738*d;
 const margin=base.margin+rotation+availability;
 return {covered,schedule:base.margin,rotationOnly:base.margin+.3156*a+.0712*b,
  rotation,availability,margin,homeSpread:-margin,productionEligible:false};
}
