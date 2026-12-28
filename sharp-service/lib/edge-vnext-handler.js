import {labSnapshot} from './provider-protection.js';
import {loadBoxes} from './nba-tempo-boxes.js';
import {projectGameLines} from "./nba-game-totals.js";
import {manualHistory} from './nba-manual-history.js';
import { buildEdgeBoard } from "./edge-vnext-board.js";
import { parseEspnScoreboard } from "./nba-vnext-baseline.js";
import { backtestNbaBaseline } from "./nba-vnext-backtest.js";
import { buildTeamScoringContext } from "./team-scoring-context.js";
import nbaPropScenariosHandler from '../handlers/nba-prop-scenarios.js';
import { poissonMass, thresholdProbability, priceKalshi, priceAmerican,
  comboProbability, summarizePositions } from "./edge-vnext.js";

const MAX_WAIT_MS = 18000;
function cleanUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed : null;
  } catch { return null; }
}
function respond(res, code, payload) {
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(code).json(payload);
}
async function getNflModel(req) {
  // The admin lab shares refreshes across devices.
  const origin = process.env.EDGE_LAB_VNEXT_NFL_MODEL_URL ||
    (process.env.VERCEL_ENV==="production" ? "https://sports-analytics-prediction-system-tau.vercel.app/api/nflmodel" :
      process.env.VERCEL_URL ? "https://" + process.env.VERCEL_URL + "/api/nflmodel" : "");
  const url = cleanUrl(origin);
  if (!url) throw new Error("NFL model source URL is not configured");
  const controller = new AbortController();
  const timeout = setTimeout(()=>controller.abort(),MAX_WAIT_MS);
  try {
    const r = await fetch(url,{signal:controller.signal,headers:{"accept":"application/json"},cache:"no-store"});
    if (!r.ok) throw new Error("NFL model HTTP " + r.status);
    const data = await r.json();
    if (!data || data.error || data.league!=="NFL") throw new Error("NFL model unavailable");
    return data;
  } finally { clearTimeout(timeout); }
}
const ESPN_NBA="https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard";
async function fetchNbaScoreboard(date) {
  const url=new URL(ESPN_NBA);
  url.searchParams.set("dates",date.replaceAll("-",""));
  url.searchParams.set("limit","200");
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),5000);
  try {
    const r=await fetch(url,{signal:controller.signal,cache:"no-store",
      headers:{accept:"application/json"}});
    if(!r.ok)throw new Error("NBA scores feed HTTP "+r.status);
    const games=parseEspnScoreboard(await r.json());
    return {games,observedAt:new Date().toISOString()};
  } finally {clearTimeout(timeout);}
}
async function fetchNbaMarketBoard(target) {
  // Reuse the existing protected/cached board service.
  const url=cleanUrl(process.env.EDGE_LAB_VNEXT_BOARD_URL ||
    "https://sports-analytics-prediction-system-tau.vercel.app/api/board");
  if(!url)return {};
  url.searchParams.set("leagues","NBA");
  url.searchParams.set("limit","50");
  url.searchParams.set("startsAfter",target+"T00:00:00Z");
  url.searchParams.set("startsBefore",dateForOffset(target,2)+"T00:00:00Z");
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(12000),cache:"no-store",headers:{accept:"application/json"}});
    if(!response.ok)return {};
    const data=await response.json();
    return Array.isArray(data?.events)&&data.events.length<=100?data:{};
  } catch {return {};}
}
function dateForOffset(iso,days){
  const d=new Date(Date.parse(iso+"T12:00:00Z") + days*86400000);
  return d.toISOString().slice(0,10);
}
export async function fetchNbaBaseline(target, audit=false, quotes=false, tempo=false) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(target)||
     new Date(target+"T00:00:00Z").toISOString().slice(0,10)!==target)
    throw Error("Valid NBA slate date YYYY-MM-DD required");
  const today=new Intl.DateTimeFormat("en-US",{
    timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"
  }).formatToParts(new Date()).reduce((acc,p)=>{if(p.type==="year"||p.type==="month"||p.type==="day")acc[p.type]=p.value;return acc;},{});
  const daysDiff=(Date.parse(target+"T00:00:00Z")-Date.parse(today.year+"-"+today.month+"-"+today.day+"T00:00:00Z"))/86400000;
  if(daysDiff < -1 || daysDiff > 2)throw Error("NBA research limited to current and next two dates");
  // Keep the same 21 completed dates for every visible pregame quote.
  // Later schedules are optional and never become historical inputs.
  const lookahead=tempo&&daysDiff===0&&!audit&&!quotes?2:0;
  const dates=Array.from({length:22+lookahead},(_,i)=>dateForOffset(target,i-21));
  const results=new Array(dates.length);let cursor=0;
  async function worker() {
    while(cursor<dates.length){
      const i=cursor++;try{results[i]={ok:true,...await fetchNbaScoreboard(dates[i])};}
      catch(e){results[i]={ok:false,error:String(e.message||e)};}
    }
  }
  const [marketBoard]=await Promise.all([quotes?fetchNbaMarketBoard(target):Promise.resolve(null),
    Promise.all(Array.from({length:6},worker))]);
  if(!results[21]?.ok)throw Error("Upcoming NBA scoreboard unavailable");
  const history=results.slice(0,21),successful=history.filter(x=>x.ok).length;
  const asOf=new Date().toISOString();
  const report=projectGameLines({
    historicalGames:history.flatMap(x=>x.games||[]),
    upcomingGames:results.slice(21).flatMap(day=>day.ok?day.games||[]:[]),asOf,
    historyComplete:successful===history.length,marketBoard
  });
  const validation = audit ? backtestNbaBaseline({games:history.flatMap(x=>x.games||[])}) : null;
  const auditSummary = validation ? (({records, ...summary}) => summary)(validation) : null;
  const observedAt=successful?history.filter(x=>x.ok).map(x=>x.observedAt).sort().at(-1):null;
  const rows=(report.rows||[]).map(row=>({...row,teamScoringContext:buildTeamScoringContext({
    sport:'NBA',event:{eventId:row.eventId,startsAt:row.startsAt,home:{teamId:row.home,teamName:row.home},away:{teamId:row.away,teamName:row.away}},
    games:history.flatMap(x=>x.games||[]),cutoffAt:asOf,observedAt
  })}));
  if(tempo&&report.historyComplete)report.boxes=await loadBoxes(history.flatMap(x=>x.games||[]),rows);
  return {...report,rows,backtest:auditSummary,scoreboardCoverage:{daysRequested:history.length,
    daysAvailable:successful,upcomingAvailable:true,source:"ESPN NBA scoreboard"}};
}

function finiteInput(value, max=1e6) {
  const x = Number(value);
  return value === undefined || value === null || value === "" || !Number.isFinite(x) || Math.abs(x)>max ? null : x;
}
export default async function handler(req,res) {
  if(req.method!=="GET") {res.setHeader("Allow","GET");return respond(res,405,{error:"GET only"});}
  const mode = String(req.query?.mode || "board");
  if(req.query?.sync==="1"){
    if(!["nba","board"].includes(mode))return respond(res,400,{error:"Unknown sync mode"});
    try{
      const snapshot=await labSnapshot(mode,async()=>{
        if(mode==="nba"){
          const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York"}).format(new Date());
          return fetchNbaBaseline(today,true,true);
        }
        return nflBoard(req);
      });
      return respond(res,200,snapshot);
    }catch{return respond(res,503,{error:"Model sync unavailable. Retrying automatically."});}
  }
  if(mode==="nba-manual-history"){
    const data=await manualHistory(req.query).catch(()=>null);
    return respond(res,data?200:503,data??{status:"UNAVAILABLE",productionEligible:false});
  }
  if(mode==="nba-prop-scenarios")return nbaPropScenariosHandler(req,res);
  if(mode==="alt") {
    const lambda=finiteInput(req.query.mean,200), threshold=finiteInput(req.query.threshold,1000);
    const direction=String(req.query.direction||"at_least");
    if(lambda===null||threshold===null) return respond(res,400,{error:"Valid count mean and threshold required"});
    const pmf=poissonMass(lambda);
    const probability=pmf?thresholdProbability({pmf,threshold,direction}):null;
    if(!probability) return respond(res,400,{error:"Unsupported count distribution or line"});
    const odds=finiteInput(req.query.odds,100000);
    const quote=odds===null?null:priceAmerican({...probability,odds});
    const kalshiPrice=finiteInput(req.query.kalshiPrice,1);
    const fees=finiteInput(req.query.fees,100000);
    const contract=kalshiPrice===null?null:priceKalshi({
      winProbability:probability.winProbability,contractPrice:kalshiPrice,
      fees:fees??0,contracts:1
    });
    return respond(res,200,{mode,modelOrigin:"USER_SUPPLIED_POISSON_SCENARIO",
      calibrated:false,productionEligible:false,decision:"AVOID",distribution:"Poisson count",
      input:{mean:lambda,threshold,direction},probability,americanQuote:quote,kalshiContract:contract,
      warning:"Scenario only. A user-entered mean is not an independently trained model forecast; count Poisson is not appropriate for yardage, rebounds without validation, or winning margins."});
  }
  if(mode==="combo") {
    const raw=String(req.query.probabilities||"");
    if(raw.length>200) return respond(res,400,{error:"Too many probabilities"});
    const tokens=raw.split(",");
    if(!tokens.length||tokens.length>12||tokens.some(x=>!x.trim())) return respond(res,400,{error:"Provide 1-12 probabilities as decimals"});
    const legs=tokens.map((x,i)=>({probability:finiteInput(x,1),outcomeKey:"leg-"+i}));
    const joint=comboProbability({legs,independenceVerified:false});
    return joint?respond(res,200,{mode,decision:"AVOID",joint,
      warning:"Shared teams, players or markets can be correlated. Independence is not assumed."})
      :respond(res,400,{error:"Probabilities must each be between zero and one"});
  }
  if(mode==="nba") {
    if(String(req.query.live||"0")!=="1") {
      return respond(res,200,{state:"NOT_REQUESTED",productionEligible:false,
        message:"NBA baseline loads only after explicit refresh. Free scoreboard requests."});
    }
    const today=new Intl.DateTimeFormat("en-US",{
      timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"
    }).formatToParts(new Date()).reduce((acc,p)=>{
      if(p.type==="year"||p.type==="month"||p.type==="day")acc[p.type]=p.value;
      return acc;
    },{});
    try {
      const report=await fetchNbaBaseline(String(req.query.date||(today.year+"-"+today.month+"-"+today.day)),String(req.query.audit||"0")==="1",String(req.query.quotes||"0")==="1",req.query.tempo==="1");
      return respond(res,200,report);
    } catch(e) {
      return respond(res,200,{status:"UNAVAILABLE",productionEligible:false,
        rows:[],reason:e instanceof Error?e.message:"NBA baseline unavailable"});
    }
  }
  if(mode==="ledger") {
    let entries;
    try {entries=JSON.parse(String(req.query.entries||"[]"))} catch {return respond(res,400,{error:"Invalid entries"});}
    if(!Array.isArray(entries)||entries.length>30) return respond(res,400,{error:"Maximum 30 entries"});
    const result=summarizePositions(entries);
    return result?respond(res,200,{mode,...result}):respond(res,400,{error:"Invalid or unsettled positions"});
  }
  if(mode!=="board") return respond(res,400,{error:"Unknown mode"});
  const now=new Date().toISOString();
  if(String(req.query.live||"0")!=="1") {
    return respond(res,200,{...buildEdgeBoard({now}),requestRequired:true,
      message:"Click Refresh NFL to fetch existing model. May consume third-party odds-provider quota."});
  }
  return respond(res,200,await nflBoard(req));
}
async function nflBoard(req){
  try {
    const nfl=await getNflModel(req);
    return {...buildEdgeBoard({nflResponse:nfl,now:new Date().toISOString()}),
      source:"existing /api/nflmodel",requestRequired:false};
  } catch(error) {
    return {...buildEdgeBoard({now:new Date().toISOString()}),
      requestRequired:false,sourceError:error instanceof Error?error.message:"Model source unavailable"};
  }
}
