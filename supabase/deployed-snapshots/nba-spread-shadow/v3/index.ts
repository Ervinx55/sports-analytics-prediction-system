import {prepare,partition} from './data.js';
import {predict,scoreboard,horizon,officialResult,officialClose} from './model.js';

const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const base=Deno.env.get('SUPABASE_URL')!+'/rest/v1/';
async function db(path:string,body?:unknown){
 const r=await fetch(base+path,{method:body===undefined?'GET':'POST',
  headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json',
   Prefer:'resolution=ignore-duplicates,return=minimal'},
  body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('db '+path.split('?')[0]+' '+r.status);
 const text=await r.text();
 return text?JSON.parse(text):null;
}
const eastern=(t:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(t);
const key=(id:string,start:string)=>id+'|'+Date.parse(start);
async function board(date:string){
 const payload=await db('rpc/nba_shadow_board_v1',{slate:date});
 if(!Array.isArray(payload?.events))throw Error('missing archived slate');
 return payload.events.map(scoreboard).filter(Boolean).map((r:any)=>({...r,observed:payload.observed}));
}
async function run(){
 const now=Date.now(),tips:string[]=[],errors:string[]=[];
 const report={events:0,insertAttempts:0,results:0,closes:0,sharpSnapshots:0,errors};
 const problem=(area:string,e:unknown)=>errors.push(area+': '+String(e).slice(0,165));
 try{
  const recent=await db('nba_spread_grades_v1?select=event_id,tip,home,away,nba_id,phase,grade,closing_points&tip=gte.'+
   encodeURIComponent(new Date(now-7*86400000).toISOString()));
  const known=new Set(recent.map((r:any)=>key(r.event_id,r.tip)+r.phase));
  const pending=new Map<string,any>();
  // Include older unresolved records for late scores and archived closes.
  for(const r of await db('nba_spread_grades_v1?select=event_id,tip,home,away,nba_id,grade,closing_points&or=(grade.eq.PENDING,and(grade.neq.VOID,closing_points.is.null))&order=tip.asc')){
   pending.set(key(r.event_id,r.tip),r);
  }
  const dates=new Set([eastern(now),eastern(now+3600000)]);
  for(const r of pending.values())if(r.grade==='PENDING'&&Date.parse(r.tip)<now)dates.add(eastern(Date.parse(r.tip)));
  const events:any[]=[];
  await Promise.all([...dates].map(async date=>{
   try{events.push(...await board(date));}catch(e){problem(date,e);}
  }));
  report.events=events.length;
  for(const r of pending.values()){
   if(r.grade!=='PENDING')continue;
   const e=events.find(e=>e.id===r.event_id);
   if(!e||e.home!==r.home||e.away!==r.away)continue;
   const voided=Date.parse(e.start)!==Date.parse(r.tip)||['STATUS_POSTPONED','STATUS_CANCELED','STATUS_CANCELLED'].includes(e.state);
   if(!voided&&!e.final)continue;
   try{
    await db('nba_spread_results_v1',{event_id:r.event_id,tip:r.tip,outcome:voided?'VOID':'FINAL',
     home_score:voided?null:e.final[0],away_score:voided?null:e.final[1]});
    r.grade=voided?'VOID':'FINAL';report.results++;
   }catch(err){problem('result '+e.id,err);}
  }
  const targets=events.filter(e=>{
   if(e.state!=='STATUS_SCHEDULED'||Date.parse(e.start)<=now||e.neutral)return false;
   tips.push(e.start);
   const phase=horizon(e.start,now);
   if(!phase||known.has(key(e.id,e.start)+phase))return false;
   if(!(now-Date.parse(e.observed)>=0&&now-Date.parse(e.observed)<=600000)){
    problem(e.id,'stale scoreboard');return false;
   }
   if(!e.quote){problem(e.id,'no usable DraftKings line');return false;}
   return true;
  });
  if(targets.length){
   const season=targets[0].season;
   try{
    const [history,injuries,snapshots]=await Promise.all([prepare(season),
     partition('injury_report',season).catch(e=>{problem('injuries',e);return [];}),
     db('rpc/nba_shadow_pairs_v1',{}).catch(e=>{problem('paired quotes',e);return [];})]);
    report.sharpSnapshots=snapshots.length;
    for(const e of targets){
     try{
      const record=predict(e,history,injuries,snapshots,Date.now());
      record.evidence.observed=e.observed;
      if(Date.now()-Date.parse(e.observed)>600000)throw Error('expired entry');
      await db('nba_spread_shadow_v1',record);report.insertAttempts++;
     }catch(err){problem('forecast '+e.id,err);}
    }
   }catch(err){problem('history',err);}
  }
  const overdue=[...pending.values()].filter(r=>r.grade==='PENDING'&&Date.parse(r.tip)<now-6*3600000);
  for(const season of new Set(overdue.map(r=>2001+Number(r.nba_id.slice(3,5))))){
   try{
    const [schedule,teams]=await Promise.all([partition('schedule',season),partition('team_game_logs',season)]);
    for(const r of overdue){
     const result=officialResult(r,schedule,teams);
     if(!result)continue;
     await db('nba_spread_results_v1',{event_id:r.event_id,tip:r.tip,...result});
     r.grade=result.outcome;report.results++;
    }
   }catch(e){problem('official results',e);}
  }
  const finished=[...pending.values()].filter(r=>r.grade!=='PENDING'&&r.grade!=='VOID'&&r.closing_points==null);
  for(const season of new Set(finished.map(r=>2001+Number(r.nba_id.slice(3,5))))){
   try{
    const lines=await partition('betting_lines',season);
    for(const r of finished){
     const close=officialClose(r,lines);
     if(!close)continue;
     await db('nba_spread_closes_v1',{event_id:r.event_id,tip:r.tip,...close});report.closes++;
    }
   }catch(e){problem('archive close',e);}
  }
 }catch(e){problem('run',e);}
 await db('nba_spread_runs_v1',{tips,report});
 return report;
}
Deno.serve(async req=>{
 const ticket=req.headers.get('x-shadow-ticket');
 if(req.method!=='POST'||!ticket||!/^[0-9a-f-]{36}$/.test(ticket)||
    await db('rpc/consume_nba_shadow_v1',{ticket})!==true)return new Response('Forbidden',{status:403});
 return Response.json(await run());
});
