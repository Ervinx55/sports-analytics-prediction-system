// Central date. Each row drives both the slip and the corresponding single.
const original = [
 // sport, away, home, player team, player, stat, direction, line
 ['NBA','OKC','HOU','OKC','Aday Mara','rebounds','under',13.5],
 ['NBA','BKN','NY','NY','Karl-Anthony Towns','rebounds','under',15.5],
 ['NBA','MIN','GS','GS','Stephen Curry','points','over',19.5],
 ['NBA','OKC','HOU','HOU',null,'moneyline','home',0],
 ['NBA','UTAH','SAC','SAC',null,'spread','home',14.5],
 ['NBA','IND','DEN',null,null,'total','under',252.5],
 ['NFL','CAR','PIT','CAR','Bryce Young','passing yards','over',149.5],
 ['NFL','CAR','PIT','PIT','DK Metcalf','receptions','over',1.5],
 ['NFL','TB','ATL','TB','Baker Mayfield','passing yards','over',149.5],
 ['NFL','SF','KC','SF','Brock Purdy','passing yards','under',324.5],
 ['NFL','TEN','LV','TEN','Cam Ward','passing yards','over',149.5],
 ['NFL','TEN','LV',null,null,'total','over',33.5],
 ['NFL','JAX','DAL','DAL',null,'spread','home',16.5]
];
export function selection([sport,away,home,team,player,market,side,line,live=false]){
 const key=player||(sport==='NFL'&&home==='MIA'?'NFL:MIA':home);
 const matchup=away+' at '+home;
 const label=player?player+' · '+team+' · '+(side==='under'?'Under '+line:(line+0.5)+'+')+' '+market:
  market==='team total'?team+' team total · '+(side==='under'?'Under ':'Over ')+line:
  market==='total'?matchup+' · '+(side==='under'?'Under ':'Over ')+line:
  market==='moneyline'?'Houston Rockets to win':({DAL:'Dallas Cowboys',SAC:'Sacramento Kings'}[team]||team)+' +'+line;
 const hit=r=>{
  if(side==='away')return r.away+line>r.home;
  if(side==='home')return r.home+line>r.away;
  const value=player?r.actual:market==='team total'?r[team===home?'home':'away']:r.home+r.away;
  return side==='under'?value<line:value>line;
 };
 return {key,label,hit,sport,kind:player?'props':'games',matchup,away,home,team,player,market,side,line,live};
}
export const picks=original.map(selection);
// Full game markets. Negative totals denote unders. A null spread denotes Houston ML.
const games=[
 ['NFL','LAC','MIA','LAC',7.5,26.5,true],
 ['NFL','CAR','PIT','CAR',6.5,-52.5,true],
 ['NFL','NE','NYJ','NYJ',5.5,-58.5,true],
 ['NFL','CLE','BAL','BAL',7.5,-61.5,true],
 ['NFL','ARI','NO','NO',7.5,35.5,true],
 ['NFL','TB','ATL','TB',2.5,27.5,true],
 ['NFL','JAX','DAL','DAL',16.5,35.5],
 ['NFL','SF','KC','SF',13.5,27.5],
 ['NFL','TEN','LV','TEN',20.5,30.5],
 ['NBA','OKC','HOU','HOU',null,194.5],
 ['NBA','BKN','NY','NY',13.5,-242.5],
 ['NBA','MIN','GS','GS',28.5,195.5],
 ['NBA','UTAH','SAC','SAC',14.5,205.5],
 ['NBA','MIL','ORL','ORL',12.5,194.5],
 ['NBA','WSH','CLE','CLE',13.5,199.5],
 ['NBA','POR','DET','DET',18.5,190.5],
 ['NBA','IND','DEN','DEN',15.5,-258.5],
 ['NBA','CHA','MIA','MIA',16.5,191.5],
 ['NBA','MEM','LAL','LAL',19.5,192.5],
 ['NBA','ATL','SA','SA',19.5,-246.5],
 ['NBA','PHI','LAC','PHI',16.5,191.5]
];
export const mixed51=[
 ...games.flatMap(([sport,away,home,team,spread,total,live])=>[
  selection([sport,away,home,team,null,spread===null?'moneyline':'spread',team===home?'home':'away',spread??0,live]),
  selection([sport,away,home,null,null,'total',total<0?'under':'over',Math.abs(total),live])
 ]),
 ...picks.filter(p=>p.player&&(p.sport==='NBA'||p.player==='Cam Ward')),
 ...[
  ['JAX','DAL','JAX','Trevor Lawrence','under',399.5],
  ['JAX','DAL','DAL','Dak Prescott','under',399.5],
  ['SF','KC','SF','Brock Purdy','under',349.5],
  ['SF','KC','KC','Patrick Mahomes','under',374.5],
  ['TEN','LV','LV','Fernando Mendoza','over',124.5]
 ].map(([away,home,team,name,side,line])=>selection(['NFL',away,home,team,name,'passing yards',side,line]))
];
export const defense6=[
 ['NBA','UTAH','SAC','SAC','Darius Acuff Jr.','points','over',14.5],
 ['NBA','WSH','CLE','CLE','Jarrett Allen','rebounds','over',5.5],
 ['NBA','WSH','CLE','CLE','Donovan Mitchell','points','under',34.5],
 ['NBA','BKN','NY','NY','Karl-Anthony Towns','rebounds','under',15.5],
 ['NFL','TEN','LV','LV','Fernando Mendoza','passing yards','over',149.5],
 ['NFL','SF','KC','SF','Brock Purdy','passing yards','under',324.5]
].map(selection);
// Both filled NBA orders share every leg except Miami's team total.
export const nba12=[
 ['NBA','MIL','ORL','MIL',null,'team total','under',101.5,true],
 ['NBA','WSH','CLE','WSH',null,'team total','under',108.5,true],
 ['NBA','CHA','MIA','MIA',null,'team total','over',114.5,true],
 ['NBA','IND','DEN','IND',null,'team total','under',119.5],
 ['NBA','MIN','GS','GS',null,'team total','over',104.5],
 ['NBA','MEM','LAL','MEM',null,'team total','over',100.5],
 ['NBA','PHI','LAC','PHI',null,'team total','under',123.5],
 ['NBA','UTAH','SAC',null,null,'total','over',231.5,true],
 ['NBA','CHA','MIA','MIA','Bam Adebayo','rebounds','under',11.5,true],
 ['NBA','POR','DET','POR','Donovan Clingan','rebounds','over',5.5,true],
 ['NBA','POR','DET','POR','Ja Morant','points','under',24.5,true],
 ['NBA','BKN','NY','NY','Jalen Brunson','points','under',29.5,true]
].map(selection);
export const nba11=nba12.filter(p=>!(p.market==='team total'&&p.team==='MIA'));
export const singles27=[...new Map([...picks,...mixed51,...defense6,...nba12,...nba11].map(p=>[p.label,p])).values()];
