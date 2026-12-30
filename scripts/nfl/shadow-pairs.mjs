// Paired point forecasts only. Neither line prices nor betting decisions enter this ledger.
export const fields={passing_yards:'passing_yards',passing_touchdowns:'passing_tds',
 rushing_yards:'rushing_yards',receiving_receptions:'receptions'};
export const settings={
  "passing_yards": {
    "window": 4,
    "robust": 0,
    "weight": 0.25,
    "scale": 0.95,
    "offset": 10
  },
  "passing_touchdowns": {
    "window": 8,
    "robust": 0,
    "weight": 0,
    "scale": 1,
    "offset": 0
  },
  "rushing_yards": {
    "window": 8,
    "robust": 0.5,
    "weight": 0.5,
    "scale": 1,
    "offset": -4
  },
  "receiving_receptions": {
    "window": 8,
    "robust": 0,
    "weight": 0.5,
    "scale": 0.95,
    "offset": -0.1
  }
};
export const version='paired-v1';
export const rushingV2='rushing-v2';
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function median(a){
 const b=[...a].sort((x,y)=>x-y);
 return (b[Math.floor(b.length/2)]+b[Math.floor((b.length-1)/2)])/2;
}
export function predict(row,p){
 if(!row.history.length||!p)return row.current;
 const h=row.history.slice(0,p.window);
 const center=(1-p.robust)*mean(h)+p.robust*median(h);
 return Math.max(0,p.scale*((1-p.weight)*center+p.weight*row.prediction)+p.offset);
}

export const numeric=v=>typeof v==='number'&&Number.isFinite(v)?v:
 typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v.trim())?Number(v):null;
export const key=r=>[r.gameId,r.team,r.id,r.market].join('|');
export function freeze(ledger,r){
 if(!Object.hasOwn(fields,r.market)||!r.id||!r.team||!r.gameId||
    !Number.isFinite(r.current)||!Number.isFinite(r.challenger)||
    !(Date.parse(r.recordedAt)<Date.parse(r.cutoff))||ledger.has(key(r)))return false;
 ledger.set(key(r),{...r,version:r.market==='rushing_yards'?rushingV2:version,productionWeight:0,status:'PENDING'});
 return true;
}
export function grade(r,g,stats,now){
 if(!g||r.gameId!==g.game_id||g.game_type!=='REG'||+g.week!==r.week||+g.season!==r.season||
    ![g.home_team,g.away_team].includes(r.team)||r.status==='VOID')return;
 const cutoff=Date.parse(g.gameday+'T00:00:00Z');
 if(!(Date.parse(r.recordedAt)<cutoff)){r.status='VOID';return;}
 if(!(now>cutoff+36*3600000)||numeric(g.home_score)===null||numeric(g.away_score)===null)return;
 const matches=stats.filter(s=>s.player_id===r.id&&s.team===r.team&&+s.season===r.season&&
    +s.week===r.week&&(!s.game_id||s.game_id===r.gameId)&&(!s.season_type||s.season_type==='REG')&&
    (!s.opponent_team||s.opponent_team===(g.home_team===r.team?g.away_team:g.home_team)));
 const actual=matches.length===1?numeric(matches[0][fields[r.market]]):null;
 if(actual===null){
  if(r.status==='PENDING'&&now>cutoff+7*86400000)r.status='NO STAT';
  return;
 }
 if(r.actual===actual&&r.status==='GRADED')return;
 Object.assign(r,{actual,status:'GRADED',gradedAt:new Date(now).toISOString(),
  currentError:Math.abs(actual-r.current),challengerError:Math.abs(actual-r.challenger)});
}
export function summary(rows){
 return [...Object.keys(fields),rushingV2].map(m=>{
  const all=rows.filter(r=>r.market==='rushing_yards'
   ? (r.version===rushingV2?rushingV2:r.market)===m
   : r.market===m),done=all.filter(r=>r.status==='GRADED');
  const avg=fn=>done.length?mean(done.map(fn)).toFixed(3):'—';
  return [m,all.filter(r=>r.status==='PENDING').length,done.length,
   all.filter(r=>['NO STAT','VOID'].includes(r.status)).length,
   avg(r=>r.currentError),avg(r=>r.challengerError),avg(r=>r.challenger-r.actual)];
 });
}
