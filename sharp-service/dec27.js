// Central date. Each row drives both the slip and the corresponding single.
export const picks = [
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
].map(([sport,away,home,team,player,market,side,line])=>{
 const key=player||home;
 const matchup=away+' at '+home;
 const label=player?player+' · '+team+' · '+(side==='under'?'Under '+line:(line+0.5)+'+')+' '+market:
  market==='total'?matchup+' · '+(side==='under'?'Under ':'Over ')+line:
  market==='moneyline'?'Houston Rockets to win':(home==='DAL'?'Dallas Cowboys':'Sacramento Kings')+' +'+line;
 const hit=r=>{
  if(side==='home')return r.home+line>r.away;
  const value=player?r.actual:r.home+r.away;
  return side==='under'?value<line:value>line;
 };
 return {key,label,hit,sport,kind:player?'props':'games',matchup,away,home,team,player,market};
});
