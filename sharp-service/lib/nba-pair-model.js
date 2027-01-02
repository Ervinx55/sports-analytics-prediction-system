import {project} from '../nba-manual-model.js';
import {freezeBuyShadow,buyShadowReport} from './nba-buy-shadow.js';

const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const implied=o=>o>0?100/(100+o):-o/(100-o);
export const fields={points:'PTS',rebounds:'REB',assists:'AST',threePointersMade:'3PT'};
export function pair(row,history,now){
 const {line,market,over,under}=row;
 if(!Object.values(fields).includes(market)||!(line>0&&line%1===.5)||
   ![over,under].every(o=>Number.isSafeInteger(o)&&Math.abs(o)>=100))return;
 const sum=implied(over)+implied(under);
 if(sum<.98||sum>1.18)return;
 const fair=implied(over)/sum;
 const base=project(row,history,now);
 if(!Number.isFinite(base.over))return;
 const games=history.games.slice(0,10),mins=games.map(g=>g.minutes);
 const flags=[];
 if(base.minutes<24)flags.push('Low minutes');
 if(Math.max(...mins)-Math.min(...mins)>15||Math.abs(mean(mins.slice(0,3))-base.minutes)>5)flags.push('Variable role');
 let attempts=null,shot=null;
 if(market==='3PT'){
  if(games.some(g=>!Number.isInteger(g.attempts)||g.attempts<g['3PT']||g.attempts>50))return;
  attempts=mean(games.map(g=>g.attempts));
  if(attempts<6)flags.push('Low attempt volume');
  const rate=(games.reduce((s,g)=>s+g['3PT'],0)+7)/(10*attempts+20);
  const mu=rate*attempts;
  let term=Math.exp(-mu),cdf=term;
  for(let i=1;i<=line;i++){term*=mu/i;cdf+=term;}
  shot=Math.max(0,1-cdf);
 }
 const blended=(base.over+fair)/2;
 const adjusted=shot===null?blended:(shot+fair)/2;
 const v3=.8*fair+.2*base.over;
 const v3Side=v3>implied(over)+.03?'OVER':1-v3>implied(under)+.03?'UNDER':'PASS';
 const {readiness,...quote}=row;
 const forecast={...quote,v3,v3Side,v3Version:'80-market-20-history-3pp-v1',version:'nba-pair-v1',productionEligible:false,baseline:base.over,fair,blended,adjusted,
   minutes:base.minutes,attempts,flags,sample:base.n};
 return {...forecast,buyShadow:freezeBuyShadow(forecast,readiness,now)};
}

export function settle(f,data){
 const c=data?.header?.competitions?.[0];
 if(data?.header?.id!==f.game||!c?.status?.type?.completed||c.status.type.name!=='STATUS_FINAL'||
  Date.parse(c.date)!==Date.parse(f.espnTip)||!['home','away'].every(s=>c.competitors?.some(x=>x.homeAway===s&&x.team?.id===f[s])))return;
 const team=data.boxscore?.players?.find(t=>t.team?.id===f.team);
 const matches=(team?.statistics||[]).flatMap(g=>(g.athletes||[]).filter(p=>p.athlete?.id===f.athlete&&g.labels?.includes(f.market)).map(p=>({g,p})));
 if(matches.length!==1)return;
 const {g,p}=matches[0];
 if(p.didNotPlay===true)return {status:'DNP'};
 const read=k=>p.stats?.[g.labels.indexOf(k)];
 if(!/^\d+$/.test(String(read('MIN')))||+read('MIN')<=0)return;
 let value=read(f.market);
 if(f.market==='3PT'){
  const m=/^(\d+)-(\d+)$/.exec(value);
  if(!m||+m[1]>+m[2])return;
  value=m[1];
 }
 if(!/^\d+$/.test(String(value)))return;
 return {status:'FINAL',actual:+value,minutes:+read('MIN'),win:+value>f.line};
}

// Fixed one-unit simulation. Count one first-seen main quote per athlete/stat/game.
export function report(rows){
 const done=rows.filter(r=>r.grade?.status==='FINAL');
 const groups=['MAIN','ALTERNATE'].flatMap(type=>['all','3PT','REB','AST','PTS'].map(market=>{
  const pool=done.filter(r=>market==='all'||r.forecast.market===market);
  const seen=new Set();
  const main=pool.filter(({forecast:f})=>{
   const key=[f.game,f.athlete,f.market,type==='MAIN'?'first':f.line].join('/');
   if(f.type!==type||seen.has(key))return false;
   seen.add(key);return true;
  });
  const scores=['baseline','fair','blended','adjusted','v3','guarded'].map(model=>{
   let squared=0,n=0;
   const bucket=()=>({picks:0,wins:0,units:0});
   const total=bucket(),OVER=bucket(),UNDER=bucket();
   const stats=b=>({...b,roi:b.picks?b.units/b.picks:null});
   for(const {forecast:f,grade:g} of main){
    const p=f[model==='guarded'?'adjusted':model];
    if(!Number.isFinite(p))continue;
    n++;
    squared+=(p-Number(g.win))**2;
    const over=model==="v3"?f.v3Side==="OVER":p>implied(f.over);
    if(model==="v3"?!["OVER","UNDER"].includes(f.v3Side):!over&&1-p<=implied(f.under))continue;
    if(model==='guarded'&&(f.flags.length||Math.max(p,1-p)<.60))continue;
    const odds=over?f.over:f.under;
    for(const b of [total,over?OVER:UNDER]){
     b.picks++;
     if(over===g.win){b.wins++;b.units+=odds>0?odds/100:-100/odds;}else b.units--;
    }
   }
   return {model,n,brier:n&&model!=='guarded'?squared/n:null,...stats(total),OVER:stats(OVER),UNDER:stats(UNDER)};
  });
  const tracked=rows.filter(({forecast:f})=>f.type===type&&(market==='all'||f.market===market)&&Number.isFinite(f.v3));
  const pending=tracked.filter(r=>!r.grade);
  return {market,type,n:main.length,scores,tracked:tracked.length,pending:pending.length,
   nextSides:['OVER','UNDER','PASS'].map(side=>pending.filter(r=>r.forecast.v3Side===side).length)};
 }));
 return {groups,buyShadow:buyShadowReport(rows),total:rows.length,graded:done.length,alternates:rows.filter(r=>r.forecast.type==='ALTERNATE').length,
  pending:rows.filter(r=>!r.grade).length,dnp:rows.filter(r=>r.grade?.status==='DNP').length,
  latest:rows.at(-1)?.captured,productionEligible:false};
}