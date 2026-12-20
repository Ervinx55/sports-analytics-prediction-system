import {spreadFeatures} from '../../../sharp-service/lib/nba-spread.js';
import {rotationFeatures} from '../../../sharp-service/lib/nba-spread-rotation.js';
import {contextFeatures,contextProjection} from '../../../sharp-service/lib/nba-spread-context.js';
import {anchorProjection} from '../../../sharp-service/lib/nba-spread-anchor.js';
import {compareOffers} from '../../../sharp-service/lib/nba-spread-shopping.js';

const codes='ATL BOS CLE NOP CHI DAL DEN GSW HOU LAC LAL MIA MIL MIN BKN NYK ORL IND PHI PHX POR SAC SAS OKC TOR UTA MEM WAS DET CHA'.split(' ');
const code=id=>codes[Number(id)-1610612737];
const alias=t=>({GS:'GSW',SA:'SAS',NY:'NYK',NO:'NOP',UTAH:'UTA',WSH:'WAS',PHO:'PHX'}[t]||t);
const number=x=>x==null||String(x).trim()===''?NaN:Number(x);
export const day=t=>new Date(t).toISOString().slice(0,10);

export function scoreboard(event){
 const c=event.competitions?.[0];
 const team=side=>c?.competitors?.find(t=>t.homeAway===side);
 const home=team('home'),away=team('away');
 if(!event.id||!home||!away||event.season?.type!==2||!Number.isFinite(Date.parse(event.date)))return null;
 const odds=c.odds?.find(o=>String(o.provider?.id)==='100')?.pointSpread;
 const row={id:String(event.id),start:new Date(event.date).toISOString(),season:event.season.year,
  home:alias(home.team.abbreviation),away:alias(away.team.abbreviation),
  state:event.status?.type?.name,neutral:c.neutralSite===true};
 const hs=number(home.score),as=number(away.score);
 if(row.state==='STATUS_FINAL'&&event.status.type.completed&&[hs,as].every(v=>Number.isInteger(v)&&v>0)&&hs!==as)
  row.final=[hs,as];
 if(row.state!=='STATUS_SCHEDULED')return row;
 const line=number(odds?.home?.close?.line),open=number(odds?.home?.open?.line);
 const ho=number(odds?.home?.close?.odds),ao=number(odds?.away?.close?.odds);
 if([line,open].every(v=>Number.isInteger(v*2)&&Math.abs(v)<=60)&&
  [ho,ao].every(v=>Number.isInteger(v)&&Math.abs(v)>=100&&Math.abs(v)<=125)&&
  number(odds?.away?.close?.line)===-line&&number(odds?.away?.open?.line)===-open)
  row.quote={line,open,ho,ao};
 return row;
}

export function buildHistory(parts){
 const games=new Map();
 for(const {schedule,teams,players} of parts){
  for(const s of schedule){
   if(!s.game_id.startsWith('002'))continue;
   games.set(s.game_id,{id:s.game_id,eventId:s.game_id,season:s.season,date:day(s.game_date),
    start:s.start_time.toISOString(),home:s.home_team_id,away:s.away_team_id,
    neutral:s.neutral_site===true,city:s.arena_city,teams:{},stats:{},reports:{}});
  }
  for(const t of teams){
   const g=games.get(t.game_id);
   if(!g)continue;
   if(day(t.game_date)!==g.date||![g.home,g.away].includes(t.team_id)||g.stats[t.team_id])throw Error('team join');
   g.stats[t.team_id]={pts:t.pts,poss:t.poss,fga:t.fga,fgm:t.fgm,threeA:t.fg3a,threeM:t.fg3m,
    ftm:t.ftm,tov:t.tov,orb:t.oreb,drb:t.dreb};
   g[t.team_id===g.home?'homeScore':'awayScore']=t.pts;
  }
  for(const p of players){
   const g=games.get(p.game_id);
   if(!g)continue;
   if(day(p.game_date)!==g.date||![g.home,g.away].includes(p.team_id))throw Error('player join');
   (g.teams[p.team_id]??=[]).push({id:p.player_id,minutes:p.min,pts:p.pts,pm:p.plus_minus,
    impact:p.pts+.4*p.fgm-.7*p.fga-.4*(p.fta-p.ftm)+.7*p.oreb+.3*p.dreb+p.stl+.7*p.ast+.7*p.blk-.4*p.pf-p.tov});
  }
 }
 for(const g of games.values())g.completed=[g.home,g.away].every(t=>g.stats[t]?.pts>0&&
  g.teams[t]?.reduce((s,p)=>s+p.pts,0)===g.stats[t].pts);
 return [...games.values()];
}

export function horizon(start,now){
 const minutes=(Date.parse(start)-now)/60000;
 return minutes>=5&&minutes<=8?'pregame':minutes>=15&&minutes<=60?'early':null;
}

export function predict(row,history,injuries,snapshots,now){
 const window=horizon(row.start,now);
 if(!window||row.neutral||!row.quote||row.state!=='STATUS_SCHEDULED')throw Error('ineligible');
 const matches=history.filter(g=>g.start===row.start&&code(g.home)===row.home&&code(g.away)===row.away);
 if(matches.length!==1)throw Error('schedule mismatch');
 const game={...matches[0],reports:{}};
 const prior=history.filter(g=>g.date<game.date&&g.completed);
 if(history.some(g=>g.season===game.season&&g.date<game.date&&!g.completed&&Date.parse(game.date)-Date.parse(g.date)<=21*86400000))
  throw Error('incomplete recent history');
 const reports=injuries.filter(r=>r.game_id===game.id&&day(r.game_date)===game.date&&
  +r.report_time<=now&&Date.parse(row.start)-r.report_time<=14400000);
 const stamp=Math.max(...reports.map(r=>+r.report_time));
 for(const r of reports)if(+r.report_time===stamp){
  game.published=r.report_time.toISOString();
  (game.reports[r.team_id]??={})[r.player_id]=r.status;
 }
 const x=spreadFeatures(prior,game.date,game.season)(game);
 if(!x)throw Error('insufficient team history');
 const z=rotationFeatures(game,prior),context=contextFeatures(game,prior);
 const independent=contextProjection(x,z,context).margin;
 const recent=snapshots.filter(s=>s.h===row.home&&s.a===row.away&&Date.parse(s.tip)===Date.parse(row.start)&&
  Date.parse(s.t)<=now).sort((a,b)=>Date.parse(a.t)-Date.parse(b.t));
 const pin=recent.filter(s=>s.books.pinnacle).map(s=>{
  const [line,opposite,ho,ao,ht,atime]=s.books.pinnacle;
  return {h:s.h,a:s.a,tip:s.tip,t:s.t,line,opposite,ho,ao,ht,atime};
 });
 const p=anchorProjection({...row,independent,open:row.quote.open,published:game.published},pin);
 if(!p)throw Error('invalid projection');
 const edge=p.margin+row.quote.line,sign=Math.sign(edge);
 if(!sign)throw Error('no side');
 const shop=compareOffers({...row,margin:p.margin},recent.at(-1));
 const comparable=shop?.sign===sign&&shop.base.points===sign*row.quote.line;
 return {event_id:row.id,tip:row.start,phase:window,home:row.home,away:row.away,nba_id:game.id,
  selection:sign,entry:sign*row.quote.line,price:sign>0?row.quote.ho:row.quote.ao,margin:p.margin,
  evidence:{version:'anchor-178-shopping-179-v1.1',book:'draftkings',open:row.quote.open,independent,
   x,z,context,injuryTime:game.published??null,rotationCovered:!!z,move:p.move,
   agreement:p.covered?Math.sign(sign*p.move):null,thresholds:[0,1,2,3,4,5].filter(v=>Math.abs(edge)>=v),
   shopping:comparable?shop:null,shoppingAt:comparable?recent.at(-1).t:null,productionEligible:false}};
}

// Recover a missed final from the NBA team logs only after an exact match.
export function officialResult(record,schedule,teams){
 const s=schedule.find(g=>g.game_id===record.nba_id&&code(g.home_team_id)===record.home&&
  code(g.away_team_id)===record.away);
 if(!s)return null;
 if(+s.start_time!==Date.parse(record.tip))return {outcome:'VOID'};
 const lines=teams.filter(t=>t.game_id===record.nba_id&&day(t.game_date)===day(s.game_date));
 const home=lines.find(t=>t.team_id===s.home_team_id)?.pts;
 const away=lines.find(t=>t.team_id===s.away_team_id)?.pts;
 if(lines.length!==2||![home,away].every(v=>Number.isInteger(v)&&v>0)||home===away)return null;
 return {outcome:'FINAL',home_score:home,away_score:away};
}
export function officialClose(record,lines){
 const matches=lines.filter(l=>l.game_id===record.nba_id&&String(l.espn_event_id)===record.event_id&&
  String(l.provider_id)==='100'&&code(l.home_team_id)===record.home&&code(l.away_team_id)===record.away);
 const q=matches[0];
 if(matches.length!==1||![q.close_spread,q.close_home_spread_odds,q.close_away_spread_odds].every(Number.isFinite)||
  !Number.isInteger(2*q.close_spread)||![q.close_home_spread_odds,q.close_away_spread_odds].every(v=>Number.isInteger(v)&&Math.abs(v)>=100))return null;
 return {home_line:q.close_spread,home_price:q.close_home_spread_odds,away_price:q.close_away_spread_odds};
}
