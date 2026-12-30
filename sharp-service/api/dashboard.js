import session from '../handlers/admin-session.js';
import workspace from '../handlers/admin-workspace.js';
import slipFinals from '../handlers/slipfinals.js';
import {recentScores} from '../lib/recent-scores.js';
import {authorized} from '../lib/admin-access.js';
import performanceHandler from '../handlers/nba-performance.js';
import nbaLiveHandler from '../handlers/nba-live-decisions.js';
import reviewedPicksHandler from '../handlers/reviewed-picks.js';
import publicMatchupsHandler from '../handlers/public-matchups.js';
import winnerHandler from '../handlers/winner-forecasts.js';
import cfbHandler from '../handlers/cfb-forecasts.js';
import {currentDecisionCard,sportPropCard} from '../current-card.js';
import edgeVnextHandler,{fetchNbaBaseline} from "../lib/edge-vnext-handler.js";
import {
  getSportsGameOddsUsageSnapshot
} from "../lib/provider-protection.js";
import {
  adaptiveRefreshPolicy,
  nearestCandidateStart
} from "../lib/adaptive-refresh.js";
import {
  fetchScheduleFallback
} from "../lib/schedule-fallback.js";

const BASE =
  "https://yeoxroijaptomomshdii.supabase.co/functions/v1";

// Bound dashboard database fan-out per runtime; share only in-flight reads.
export function createReadScheduler(limit = 4) {
  let active = 0;
  const waiting = [], pending = new Map();
  function drain() {
    while (active < limit && waiting.length) {
      const entry=waiting.shift();if(entry.expired)continue;
      entry.started=true;active++;
      Promise.resolve().then(()=>entry.task(entry.controller.signal)).then(entry.resolve,entry.reject).finally(()=>{
        clearTimeout(entry.timer);pending.delete(entry.key);active--;drain();
      });
    }
  }
  return (key,task,{timeoutMs=Infinity}={})=>{
    if(pending.has(key))return pending.get(key);
    let resolve,reject;const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail;});
    const entry={key,task,resolve,reject,controller:new AbortController(),started:false,expired:false};
    if(Number.isFinite(timeoutMs))entry.timer=setTimeout(()=>{
      entry.expired=true;entry.controller.abort();reject(new Error('Dashboard source deadline exceeded'));
      if(!entry.started){pending.delete(key);const i=waiting.indexOf(entry);if(i>=0)waiting.splice(i,1);}
    },timeoutMs);
    pending.set(key,promise);waiting.push(entry);drain();return promise;
  };
}
const scheduleDashboardRead=createReadScheduler();
const historicalReads=new Map();
const historicalPaths=new Set(['model-calibration','market-calibration','sharp-disagreement-calibration','decision-fusion-calibration','player-prop-fusion-calibration','player-prop-clv-calibration','parlay-correlation-calibration','decision-timing-calibration']);
function fetchJson(url,timeoutMs=12000){
  const historical=historicalPaths.has(new URL(url).pathname.split('/').pop());
  const saved=historicalReads.get(url);if(historical&&saved&&Date.now()-saved.at<60000)return Promise.resolve(saved.data);
  return scheduleDashboardRead(url+'|'+timeoutMs,async signal=>{
    const data=await fetchJsonNow(url,timeoutMs,signal);
    if(historical){historicalReads.set(url,{at:Date.now(),data});if(historicalReads.size>64)historicalReads.delete(historicalReads.keys().next().value);}
    return data;
  },{timeoutMs});
}

async function fetchJsonNow(url, timeoutMs = 12000, externalSignal = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: externalSignal || controller.signal,
    });
    const text = await r.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Dashboard source returned invalid JSON');
    }
    if (!r.ok) {
      throw new Error(
        `${r.status} ${url}: ${JSON.stringify(data).slice(0, 300)}`
      );
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function settled(result) {
  if (result.status === "fulfilled") {
    return { ok: true, data: result.value, error: null };
  }
  return {
    ok: false,
    data: null,
    error:
      result.reason instanceof Error
        ? result.reason.message
        : String(result.reason),
  };
}

// Only today's public ESPN projections. No caller-selected dates, audit or book requests.
const nbaCache=new Map();
async function publicNbaForecast(req,res){
  if(req.method!=='GET')return res.status(405).json({error:'GET only'});
  if(Object.keys(req.query).some(key=>!['nbaForecast','tempo'].includes(key)))return res.status(400).json({error:'Invalid forecast parameters'});
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
  const tempo=req.query.tempo==='1';
  let entry=nbaCache.get(tempo);
  if(!entry||entry.day!==day||entry.until<=Date.now()){
    entry={day,until:Date.now()+120000,pending:fetchNbaBaseline(day,false,false,tempo)};
    nbaCache.set(tempo,entry);
  }
  try{
    const {status,generatedAt,historyComplete,scoreboardCoverage,rows,boxes}=await entry.pending;
    if(!historyComplete)entry.until=Math.min(entry.until,Date.now()+15000);
    res.setHeader('Cache-Control','public, max-age=0, s-maxage=60');
    return res.status(200).json({status,generatedAt,historyComplete,scoreboardCoverage,rows,boxes,
      productionEligible:false,automaticBuyEnabled:false});
  }catch{
    entry.until=Math.min(entry.until,Date.now()+15000);
    res.setHeader('Cache-Control','no-store');
    return res.status(503).json({status:'UNAVAILABLE',rows:[]});
  }
}

export default async function handler(req, res) {
  if(req.query?.adminSession==='1')return session(req,res);
  if(req.query?.workspace!==undefined)return workspace(req,res);
  if(req.query?.slipfinals==='1')return slipFinals(req,res);
  if(req.query?.recentScores)return recentScores(req,res);
  if(req.query?.nbaForecast==='1')return publicNbaForecast(req,res);
  if(req.query?.nbaPerformance==="1")return performanceHandler(req,res);
  if(req.query?.matchups==='1')return publicMatchupsHandler(req,res);
  if(req.query?.reviewedPicks==='1')return reviewedPicksHandler(req,res);
  if(req.query?.winnerCapture==='1')return winnerHandler(req,res);
  if(req.query?.cfb==='1')return cfbHandler(req,res);
  if(req.query?.nbaLive==='1')return nbaLiveHandler(req,res);
  const view=String(req.query.view||'today');
  if(['all','calibration','sharp','system'].includes(view)||req.query?.edgeVnext==='1'){
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Vary','Authorization, Cookie');
    if(!await authorized(req.headers?.authorization,process.env.EDGE_ADMIN_PASSWORD,req.headers?.cookie)){
      return res.status(401).json({error:'Admin sign-in required'});
    }
  }
  if (req.query?.edgeVnext === "1") return edgeVnextHandler(req, res);
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "GET only" });
  }


  const extraSources={today:[],plays:['parlayCorrelation'],props:[],market:['movement','alerts'],sharp:['sharpGate'],results:['decisionResults'],calibration:['calibration','marketCalibration','sharpDisagreementCalibration','decisionFusionCalibration','playerPropFusionCalibration','playerPropClvCalibration','parlayCorrelationCalibration','decisionTimingCalibration','modelGovernance','outcomeAttribution'],system:['sharpSourceHealth','modelGovernance']};
  if(view!=='all'&&!Object.hasOwn(extraSources,view))return res.status(400).json({error:'Unknown dashboard view'});
  const sport = String(req.query.sport || "MLB").toUpperCase();
  const hours = Math.max(
    6,
    Math.min(72, Number(req.query.hours || 36))
  );

  const urls = {
    audit: `${BASE}/latest-model-audit?sport=${encodeURIComponent(
      sport
    )}&hours=12`,
    calibration: `${BASE}/model-calibration?sport=${encodeURIComponent(
      sport
    )}`,
    marketCalibration: `${BASE}/market-calibration?sport=${encodeURIComponent(
      sport
    )}&days=90`,
    results: `${BASE}/dashboard-results?sport=${encodeURIComponent(
      sport
    )}&limit=50`,
    movement: `${BASE}/market-movement?league=${encodeURIComponent(
      sport
    )}&hours=${hours}`,
    alerts: `${BASE}/market-alerts?league=${encodeURIComponent(
      sport
    )}&hours=${hours}&minBooks=3`,
    sharpGate: `${BASE}/sharp-gate-history?sport=${encodeURIComponent(
      sport
    )}&limit=50`,
    sharpDisagreementCalibration: `${BASE}/sharp-disagreement-calibration?days=90`,
    decisionFusionCalibration: `${BASE}/decision-fusion-calibration?days=90`,
    playerPropFusionCalibration: `${BASE}/player-prop-fusion-calibration?days=90`,
    playerPropClvCalibration: `${BASE}/player-prop-clv-calibration?days=90`,
    parlayCorrelation: `${BASE}/parlay-correlation-status?sport=${encodeURIComponent(sport)}`,
    parlayCorrelationCalibration: `${BASE}/parlay-correlation-calibration?days=90`,
    decisionTimingCalibration: `${BASE}/decision-timing-calibration?days=90`,
    modelGovernance: `${BASE}/model-governance-status`,
    outcomeAttribution: `${BASE}/outcome-attribution-status?days=30`,
    pipelineHealth: `${BASE}/pipeline-health-status`,
    sharpSourceHealth: `${BASE}/sharp-source-health`,
    providerHealth: `${BASE}/provider-health-status?hours=24`,
    marketCard: `${BASE}/market-card?sport=${encodeURIComponent(
      sport
    )}&hours=12`,
    playerProps: `${BASE}/player-prop-card?hours=12`,
    decisionResults: `${BASE}/decision-results?days=7`,
  };

  const requested=new Set(view==='all'?Object.keys(urls):['audit','marketCard','playerProps','pipelineHealth','results','providerHealth',...extraSources[view]]);
  // This legacy endpoint is MLB-only; it must not appear under another sport.
  if(sport!=='MLB')requested.delete('playerProps');
  const read=name=>requested.has(name)?fetchJson(urls[name]):Promise.resolve(null);
  // Put current cards and health ahead of historical analytics in the bounded queue.
  for(const name of ['audit','marketCard','playerProps','pipelineHealth','results','providerHealth'])read(name).catch(()=>{});
  const scheduleRead=Promise.allSettled([fetchScheduleFallback({sport,hours,now:Date.now()})]);

  const [audit, calibration, marketCalibration, results, movement, alerts, sharpGate, sharpDisagreementCalibration, decisionFusionCalibration, playerPropFusionCalibration, playerPropClvCalibration, parlayCorrelation, parlayCorrelationCalibration, decisionTimingCalibration, modelGovernance, outcomeAttribution, pipelineHealth, sharpSourceHealth, providerHealth, providerUsage, marketCard, playerProps, decisionResults] =
    await Promise.allSettled([
      read('audit'),
      read('calibration'),
      read('marketCalibration'),
      read('results'),
      read('movement'),
      read('alerts'),
      read('sharpGate'),
      read('sharpDisagreementCalibration'),
      read('decisionFusionCalibration'),
      read('playerPropFusionCalibration'),
      read('playerPropClvCalibration'),
      read('parlayCorrelation'),
      read('parlayCorrelationCalibration'),
      read('decisionTimingCalibration'),
      read('modelGovernance'),
      read('outcomeAttribution'),
      read('pipelineHealth'),
      read('sharpSourceHealth'),
      read('providerHealth'),
      process.env.SPORTS_ODDS_API_KEY
        ? getSportsGameOddsUsageSnapshot(
            process.env.SPORTS_ODDS_API_KEY
          )
        : Promise.reject(
            new Error("SPORTS_ODDS_API_KEY missing")
          ),
      read('marketCard'),
      read('playerProps'),
      read('decisionResults'),
    ]);

  const sources = {
    audit: settled(audit),
    calibration: settled(calibration),
    marketCalibration: settled(marketCalibration),
    results: settled(results),
    movement: settled(movement),
    alerts: settled(alerts),
    sharpGate: settled(sharpGate),
    sharpDisagreementCalibration: settled(sharpDisagreementCalibration),
    decisionFusionCalibration: settled(decisionFusionCalibration),
    playerPropFusionCalibration: settled(playerPropFusionCalibration),
    playerPropClvCalibration: settled(playerPropClvCalibration),
    parlayCorrelation: settled(parlayCorrelation),
    parlayCorrelationCalibration: settled(parlayCorrelationCalibration),
    decisionTimingCalibration: settled(decisionTimingCalibration),
    modelGovernance: settled(modelGovernance),
    outcomeAttribution: settled(outcomeAttribution),
    pipelineHealth: settled(pipelineHealth),
    sharpSourceHealth: settled(sharpSourceHealth),
    providerHealth: settled(providerHealth),
    providerUsage: settled(providerUsage),
    marketCard: settled(marketCard),
    playerProps: settled(playerProps),
    decisionResults: settled(decisionResults),
  };

  const sourceHealth = Object.fromEntries(
    Object.entries(sources).filter(([name])=>requested.has(name)||name==='providerUsage').map(([name, value]) => [
      name,
      { ok: value.ok, error: value.error },
    ])
  );

  const candidates = sources.audit.data?.candidates || [];
  const now = Date.now();
  const displayMarketCard=currentDecisionCard(sources.marketCard.data,{sport,now,available:sources.marketCard.ok});
  const playerPropCard=sport==='MLB'?currentDecisionCard(sources.playerProps.data,{sport,kind:'props',now,available:sources.playerProps.ok}):sportPropCard(sport);
  if(displayMarketCard.availability==='UNAVAILABLE')sourceHealth.marketCard={ok:false,error:displayMarketCard.reason};
  if(playerPropCard.availability==='UNAVAILABLE')sourceHealth.playerProps={ok:false,error:playerPropCard.reason};
  const activeCandidates = candidates.filter((c) => {
    const t = Date.parse(c.starts_at || "");
    return !Number.isFinite(t) || t > now - 4 * 60 * 60 * 1000;
  });

  let scheduleFallback = {
    ok: true,
    data: { source: null, games: [], supported: false },
    error: null
  };
  if (!activeCandidates.length) {
    const [scheduleResult] = await scheduleRead;
    scheduleFallback = settled(scheduleResult);
  }
  sourceHealth.scheduleFallback = {
    ok: scheduleFallback.ok,
    error: scheduleFallback.error
  };
  const scheduleGames = scheduleFallback.data?.games || [];

  const readyForSharp = activeCandidates.filter(
    (c) => c.verification_status === "READY_FOR_SHARP_CHECK"
  ).length;
  const watch = activeCandidates.filter(
    (c) => c.verification_status === "WATCH"
  ).length;
  const playCandidates = activeCandidates.filter(
    (c) => c.model_decision === "PLAY"
  ).length;

  const alertList =
    sources.alerts.data?.alerts ||
    sources.alerts.data?.flags ||
    [];
  const movementList = sources.movement.data?.movements || [];

  const nearestStartAt = nearestCandidateStart(
    activeCandidates.length ? activeCandidates : scheduleGames,
    now
  );
  const objectUsagePct = Number(
    sources.providerUsage.data?.mostConstrainedObjects?.usagePct
  );
  const refreshPolicy = adaptiveRefreshPolicy({
    nearestStartAt,
    priority:
      readyForSharp > 0 || watch > 0 || playCandidates > 0
        ? "critical"
        : "normal",
    now,
    providerStatus:
      sources.providerHealth.data?.status || "HEALTHY",
    recoveryState:
      sources.providerHealth.data?.selfHealing?.state || "CLOSED",
    objectUsagePct:
      Number.isFinite(objectUsagePct) ? objectUsagePct : null
  });

  return res.status(200).json({
    fetchedAt: new Date().toISOString(),
    sport,
    refreshPolicy,
    summary: {
      activeCandidates: activeCandidates.length,
      scheduleGames: scheduleGames.length,
      dataMode:
        displayMarketCard.availability==='UNAVAILABLE'||!sources.audit.ok
          ? 'DATA_UNAVAILABLE'
          : activeCandidates.length > 0
          ? "MODEL_MARKETS"
          : scheduleGames.length > 0
            ? "SCHEDULE_ONLY"
            : "EMPTY",
      readyForSharp,
      watch,
      rawPlayCandidates: playCandidates,
      auditRows:
        sources.results.data?.summary?.auditRows ?? candidates.length,
      grades: sources.results.data?.summary?.grades ?? 0,
      gameResults:
        sources.results.data?.summary?.gameResults ?? 0,
      marketSnapshots:
        sources.results.data?.summary?.marketSnapshots ?? 0,
      alerts: alertList.length,
      movements: movementList.length,
      finalPlays: displayMarketCard.summary.play,
      pending: displayMarketCard.summary.pending,
      pass: displayMarketCard.summary.pass,
      gradedMarkets: displayMarketCard.summary.markets,
      sharpGateChecks:
        sources.sharpGate.data?.summary?.historyCount ?? 0,
    },
    candidates: activeCandidates,
    games: scheduleGames,
    scheduleFallback: {
      source: scheduleFallback.data?.source || null,
      supported: scheduleFallback.data?.supported ?? false,
      error: scheduleFallback.error
    },
    calibration: sources.calibration.data || null,
    marketCalibration: sources.marketCalibration.data || null,
    sharpDisagreementCalibration: sources.sharpDisagreementCalibration.data || null,
    decisionFusionCalibration: sources.decisionFusionCalibration.data || null,
    playerPropFusionCalibration: sources.playerPropFusionCalibration.data || null,
    playerPropClvCalibration: sources.playerPropClvCalibration.data || null,
    parlayCorrelationCalibration: sources.parlayCorrelationCalibration.data || null,
    decisionTimingCalibration: sources.decisionTimingCalibration.data || null,
    modelGovernance: sources.modelGovernance.data || null,
    outcomeAttribution: sources.outcomeAttribution.data || null,
    pipelineHealth: sources.pipelineHealth.data || {
      overallStatus: "UNKNOWN",
      summary: { components: 0, healthy: 0, warming: 0, degraded: 0, criticalComponents: 0, criticalDegraded: 0 },
      components: [],
      criticalIssues: []
    },
    parlayCorrelation: sources.parlayCorrelation.data || {
      summary: { pairs: 0, recommendedIndependentPairs: 0, sameGameAuditPairs: 0, blockedPairs: 0 },
      recommended: [],
      sameGameAudit: [],
      blocked: []
    },
    grades: sources.results.data?.grades || [],
    results: sources.results.data?.results || [],
    movements: movementList,
    alerts: alertList,
    sharpSourceHealth: sources.sharpSourceHealth.data || {
      refreshCadenceMinutes: 5,
      sources: {}
    },
    providerUsage: sources.providerUsage.data || null,
    providerHealth: sources.providerHealth.data || {
      status: "UNKNOWN",
      sharedActivityDetected: false,
      summary: {
        observedEvents: 0,
        upstreamAttempts: 0,
        upstreamSuccesses: 0,
        upstreamFailures: 0,
        upstreamSuccessRatePct: null,
        rateLimits: 0,
        serverErrors: 0,
        staleServes: 0,
        sharedHits: 0,
        circuitBlocks: 0,
        probesStarted: 0,
        probeSuccesses: 0,
        probeFailures: 0,
        recoveries: 0,
        budgetBlocks: 0,
        requestBudgetBlocks: 0,
        objectBudgetBlocks: 0,
        objectsFetched: 0,
        criticalBudgetBlocks: 0,
        activeRefreshLocks: 0,
        cacheRows: 0,
        freshCacheRows: 0,
        staleCacheRows: 0,
        expiredCacheRows: 0
      },
      latest: {},
      circuit: { open: false, halfOpen: false, providers: [] },
      requestBudget: {
        shared: false,
        blockEvents24h: 0,
        criticalBlockEvents24h: 0,
        recentCriticalBlocks1h: 0,
        totalClaims: 0,
        totalDenials: 0,
        providers: []
      },
      objectUsage: {
        objectsFetched24h: 0,
        objectBudgetBlocks24h: 0,
        byConsumer: {}
      },
      selfHealing: {
        state: "CLOSED",
        probesStarted: 0,
        probeSuccesses: 0,
        probeFailures: 0,
        recoveries: 0,
        nextProbeAt: null,
        maxBackoffSeconds: 0
      },
      byConsumer: {},
      recentIncidents: []
    },
    sharpGate: sources.sharpGate.data || {
      latest: [],
      history: [],
      finalPlays: [],
      summary: { latestCount: 0, historyCount: 0, finalPlayCount: 0 },
    },
    marketCard: displayMarketCard,
    playerProps: playerPropCard,
    decisionResults: sources.decisionResults.data || {
      summary: {
        team: { total: 0, plays: 0, passes: 0, playRecord: { wins: 0, losses: 0, pushes: 0 }, passRecord: { goodPasses: 0, missedWins: 0, pushedPasses: 0 } },
        props: { total: 0, plays: 0, passes: 0, playRecord: { wins: 0, losses: 0, pushes: 0 }, passRecord: { goodPasses: 0, missedWins: 0, pushedPasses: 0 } }
      },
      team: [],
      props: [],
    },
    system: {
      sourceHealth,
      latestAuditAt:
        sources.results.data?.summary?.latestAuditAt || null,
      latestSnapshotAt:
        sources.results.data?.summary?.latestSnapshotAt || null,
      modelVersion:
        sources.calibration.data?.modelVersion || (sport==='MLB'?"MLB-v7-audit":null),
      frozenWeights:
        sources.calibration.data?.frozenWeights ?? (sport==='MLB'?true:null),
    },
  });
}
