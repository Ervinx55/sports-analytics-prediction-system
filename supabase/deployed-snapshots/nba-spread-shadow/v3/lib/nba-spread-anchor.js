// Research only. All handicaps use the home side. A negative change in
// the home handicap increases the projected home margin.
const weight=.285902;
const minute=60000;
const handicap=x=>Number.isFinite(x)&&Number.isInteger(2*x)&&Math.abs(x)<=60;
const price=x=>Number.isInteger(x)&&Math.abs(x)>=100;
const ms=x=>typeof x==='string'&&/(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(x)?Date.parse(x):NaN;

function usable(q,game,cutoff){
 const t=ms(q.t),ht=ms(q.ht),at=ms(q.atime);
 return q.h===game.home&&q.a===game.away&&ms(q.tip)===ms(game.start)&&
  handicap(q.line)&&q.opposite===-q.line&&price(q.ho)&&price(q.ao)&&
  t<=cutoff&&t>=ms(game.start)-1440*minute&&
  ht<=t&&at<=t&&t-Math.min(ht,at)<=10*minute&&Math.abs(ht-at)<=2*minute;
}

// quotes are paired, available Pinnacle spread snapshots from the SQL export.
// No closing price, final result or target-game player stats are accepted as inputs.
export function anchorProjection(game,quotes=[]){
 const {home,away,start,open,independent,published}=game;
 const cutoff=ms(start)-5*minute;
 if(!home||!away||home===away||!Number.isFinite(cutoff)||!handicap(open)||
    !Number.isFinite(independent)||(published!=null&&!(ms(published)<=cutoff)))return null;
 const pairs=quotes.filter(q=>usable(q,game,cutoff)).sort((a,b)=>ms(a.t)-ms(b.t));
 const first=pairs[0],last=pairs.at(-1);
 const covered=Boolean(first&&ms(last.t)-ms(first.t)>=30*minute&&
  cutoff-Math.min(ms(last.ht),ms(last.atime))<=10*minute);
 const move=covered?first.line-last.line:null;
 const anchored=-open+weight*(independent+open);
 const margin=anchored+(1-weight)*(move??0);
 return {anchored,move,covered,margin,homeSpread:-margin,productionEligible:false};
}
