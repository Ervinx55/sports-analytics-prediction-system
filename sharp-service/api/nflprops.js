import {screenNflEstimate} from '../lib/nfl-research-screen.js';
import {attachRosterLabels} from '../lib/public-rosters.js';
import {singlePriceEstimates,recoverNflHistory,snapProfiles} from '../lib/prop-recovery.js';
import {recoverPropQuotes,sharpPropBackup} from '../lib/prop-failover.js';
import {weatherRisk} from '../lib/nfl-weather.js';
import {researchPropsResponse,researchScopeQuery} from '../lib/nba-research-props.js';
import {bookmakerQuery} from '../lib/bookmakers.js';
import {
  leagueBaselines,
  loadNflSchedule,
  loadNflData,
  normalizeTeam,
  seasonForDate,
  teamSnapshot
} from "../lib/nfl-model.js";
import {
  PLAYER_PROP_VERSION,
  createProjectionInputIndex,
  gradePropMarket,
  loadNflPlayerData
} from "../lib/nfl-player-props.js";
import { createEventOpportunityProjector, loadEventWeatherContexts } from "../lib/nfl-event-projections.js";
import {
  optimizeSportsGameOddsObjectLimit,
  protectedSportsGameOddsFetch
} from "../lib/provider-protection.js";
import { adaptiveRefreshPolicy } from "../lib/adaptive-refresh.js";
import {
  fetchSharpApiBoardLeague,
  fetchSharpApiNflProps
} from "../lib/sharpapi-provider.js";
import {
  fetchTheOddsApiBoardLeague,
  fetchTheOddsApiNflProps
} from "../lib/the-odds-api-provider.js";

const DEFAULT_BOOKS = [
  "draftkings",
  "fanduel",
  "betmgm",
  "caesars"
];

const PLAYER_MARKETS = [
  "passing_yards",
  "passing_touchdowns",
  "rushing_yards",
  "receiving_receptions",
  "receiving_yards"
];

const PROP_PATTERNS = PLAYER_MARKETS.flatMap((stat) => [
  `${stat}-PLAYER_ID-game-ou-over`,
  `${stat}-PLAYER_ID-game-ou-under`
]);

const ENVIRONMENT_PATTERNS = [
  "points-home-game-sp-home",
  "points-away-game-sp-away",
  "points-all-game-ou-over",
  "points-all-game-ou-under"
];

const STALE_TTL_MS = 5 * 60 * 1000;

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace("+", ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function csv(value, fallback = []) {
  if (!value) return fallback;
  const raw = Array.isArray(value) ? value[0] : value;
  return String(raw)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function playerNameFromOdd(odd = {}) {
  const explicit =
    odd.playerName ||
    odd.statEntityName ||
    odd.entityName ||
    odd.participantName;
  if (explicit) return String(explicit);

  let name = String(odd.marketName || "");
  name = name
    .replace(/\s+Passing\s+Yards\s+Over\/Under.*$/i, "")
    .replace(/\s+Passing\s+Touchdowns\s+Over\/Under.*$/i, "")
    .replace(/\s+Rushing\s+Yards\s+Over\/Under.*$/i, "")
    .replace(/\s+Receiving\s+Receptions\s+Over\/Under.*$/i, "")
    .replace(/\s+Receiving\s+Yards\s+Over\/Under.*$/i, "")
    .trim();
  if (name) return name;

  return String(odd.playerID || odd.statEntityID || "")
    .replace(/_\d+_NFL$/i, "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

function compactBooks(byBookmaker = {}) {
  const out = {};
  for (const [book, price] of Object.entries(byBookmaker || {})) {
    if (!price) continue;
    out[book] = {
      odds: num(price.odds),
      line: num(price.overUnder),
      available: price.available ?? null,
      openOdds: num(price.openOdds),
      openLine: num(price.openOverUnder),
      closeOdds: num(price.closeOdds),
      closeLine: num(price.closeOverUnder),
      updatedAt: price.lastUpdatedAt ?? null
    };
  }
  return out;
}

function marketSide(odd = {}) {
  return {
    oddID: odd.oddID ?? null,
    side: odd.sideID ?? null,
    consensus: {
      odds: num(odd.bookOdds),
      fairOdds: num(odd.fairOdds),
      line: num(odd.bookOverUnder ?? odd.bookSpread),
      fairLine: num(odd.fairOverUnder ?? odd.fairSpread)
    },
    books: compactBooks(odd.byBookmaker)
  };
}

function summarizeProviderEvent(event) {
  const props = new Map();
  const markets = {
    spread: { away: null, home: null },
    total: { over: null, under: null }
  };

  for (const odd of Object.values(event.odds || {})) {
    if (!odd) continue;

    if (PLAYER_MARKETS.includes(odd.statID)) {
      const playerID = odd.playerID || odd.statEntityID || null;
      const providerPlayer =
        (playerID && event.players?.[playerID]) || null;
      const homeTeamID = event.teams?.home?.teamID ?? null;
      const awayTeamID = event.teams?.away?.teamID ?? null;
      const providerTeamID = providerPlayer?.teamID ?? null;
      const teamSide =
        providerTeamID && providerTeamID === homeTeamID
          ? "home"
          : providerTeamID && providerTeamID === awayTeamID
            ? "away"
            : null;
      const key = `${odd.statID}|${playerID || playerNameFromOdd(odd)}`;
      if (!props.has(key)) {
        props.set(key, {
          statID: odd.statID,
          playerID,
          playerName:
            providerPlayer?.name ||
            [providerPlayer?.firstName, providerPlayer?.lastName]
              .filter(Boolean)
              .join(" ") ||
            playerNameFromOdd(odd),
          playerPosition: providerPlayer?.position ?? null,
          providerTeamID,
          teamSide,
          marketName: odd.marketName ?? null,
          over: null,
          under: null
        });
      }
      if (odd.sideID === "over" || odd.sideID === "under") {
        props.get(key)[odd.sideID] = marketSide(odd);
      }
      continue;
    }

    if (odd.statID !== "points") continue;
    if (odd.betTypeID === "sp") {
      if (odd.sideID === "home") markets.spread.home = marketSide(odd);
      if (odd.sideID === "away") markets.spread.away = marketSide(odd);
    }
    if (odd.betTypeID === "ou") {
      if (odd.sideID === "over") markets.total.over = marketSide(odd);
      if (odd.sideID === "under") markets.total.under = marketSide(odd);
    }
  }

  return {
    eventID: event.eventID,
    sport: event.sportID ?? "FOOTBALL",
    league: event.leagueID ?? "NFL",
    startsAt: event.status?.startsAt ?? null,
    status: {
      started: event.status?.started ?? false,
      live: event.status?.live ?? false,
      completed: event.status?.completed ?? false,
      finalized: event.status?.finalized ?? false,
      display: event.status?.displayShort ?? null
    },
    matchup: {
      away: {
        id: event.teams?.away?.teamID ?? null,
        name:
          event.teams?.away?.names?.long ??
          event.teams?.away?.names?.medium ??
          null,
        short:
          event.teams?.away?.names?.short ??
          event.teams?.away?.names?.medium ??
          null
      },
      home: {
        id: event.teams?.home?.teamID ?? null,
        name:
          event.teams?.home?.names?.long ??
          event.teams?.home?.names?.medium ??
          null,
        short:
          event.teams?.home?.names?.short ??
          event.teams?.home?.names?.medium ??
          null
      }
    },
    markets,
    props: [...props.values()].filter((prop) => prop.over || prop.under)
  };
}

function mergePropAndBoardEvents(propEvents = [], boardEvents = []) {
  const boardByProviderID = new Map(
    boardEvents
      .filter((event) => event?.providerEventID)
      .map((event) => [String(event.providerEventID), event])
  );

  return propEvents.map((event) => {
    const board = event?.providerEventID
      ? boardByProviderID.get(String(event.providerEventID))
      : null;
    return {
      ...event,
      status: board?.status || event.status,
      matchup: board?.matchup || event.matchup,
      markets: board?.markets || event.markets || {
        spread: { away: null, home: null },
        total: { over: null, under: null }
      }
    };
  });
}

async function resolveNflPropProvider({
  researchOnly=false,
  sportsGameOddsKey,
  sharpApiKey,
  theOddsApiKey,
  books,
  startsAfter,
  startsBefore,
  refreshPolicy,
  objectPolicy,
  providerUrl
}) {
  const failures = [];

  if (sportsGameOddsKey) {
    try {
      const provider = await protectedSportsGameOddsFetch({
        url: providerUrl,
        apiKey: sportsGameOddsKey,
        freshMs: refreshPolicy.freshMs,
        staleMs: Math.max(STALE_TTL_MS, refreshPolicy.staleMs),
        timeoutMs: 8_000,
        consumer: "nfl-player-props",
        priority: "critical",
        objectPolicy
      });
      const events = (provider.payload?.data || [])
        .map(summarizeProviderEvent)
        .filter(
          (event) =>
            event.league === "NFL" &&
            event.props.length > 0
        );
      if (events.length) {
        return {
          source: "SportsGameOdds",
          events,
          cacheStatus: provider.cacheStatus,
          cacheLayer: provider.cacheLayer,
          servedStale: provider.cacheStatus === "STALE",
          objectsReturned:
            provider.cacheLayer === "upstream"
              ? provider.objectsReturned || 0
              : 0,
          failures
        };
      }
      failures.push({
        provider: "SportsGameOdds",
        status: 204,
        error: "No usable NFL player props returned"
      });
    } catch (error) {
      failures.push({
        provider: "SportsGameOdds",
        status: Number(error?.status || 502),
        error:
          error instanceof Error
            ? error.message
            : String(error),
        objectBudgetBlocked:
          Boolean(error?.objectBudgetBlocked)
      });
    }
  }

  if (sharpApiKey) {
    try {
      const backup=researchOnly?await sharpPropBackup({league:'NFL',apiKey:sharpApiKey}):null;
      if(researchOnly&&!backup)throw Object.assign(new Error('No current backup prices'),{status:204});
      const [props, board] = await Promise.all([
        backup?{events:backup.body.events.map(({players,...event})=>({...event,
          providerEventID:event.eventID.slice('sharpapi:'.length),props:players.map(p=>p.prop)}))}:fetchSharpApiNflProps({
          apiKey: sharpApiKey,
          books,
          startsAfter,
          startsBefore,
          freshMs: Math.max(60_000, refreshPolicy.freshMs),
          staleMs: Math.max(STALE_TTL_MS, refreshPolicy.staleMs)
        }),
        fetchSharpApiBoardLeague({
          apiKey: sharpApiKey,
          league: "NFL",
          books,
          startsAfter,
          startsBefore,
          freshMs: Math.max(60_000, refreshPolicy.freshMs),
          staleMs: Math.max(STALE_TTL_MS, refreshPolicy.staleMs)
        }).catch(error=>{
          // The model already supports unavailable spread/total context.
          // Never discard a valid pair because game odds were rate limited.
          if(!backup)throw error;
          failures.push({provider:'SharpAPI',scope:'game_context',status:error?.status||502});
          return {events:[]};
        })
      ]);
      const events = mergePropAndBoardEvents(
        props.events,
        board.events
      );
      if (events.length) {
        return {
          source: "SharpAPI",
          events,
          cacheStatus: props.cache?.status || "MIXED",
          cacheLayer: props.cache?.layer || "local/upstream",
          servedStale: Boolean(props.cache?.servedStale),
          objectsReturned: 0,
          failures
        };
      }
      failures.push({
        provider: "SharpAPI",
        status: 204,
        error: "No usable NFL player props returned"
      });
    } catch (error) {
      failures.push({
        provider: "SharpAPI",
        status: Number(error?.status || 502),
        error:
          error instanceof Error
            ? error.message
            : String(error)
      });
    }
  }

  if (theOddsApiKey) {
    try {
      const [props, board] = await Promise.all([
        fetchTheOddsApiNflProps({
          apiKey: theOddsApiKey,
          books,
          startsAfter,
          startsBefore,
          freshMs: Math.max(5 * 60_000, refreshPolicy.freshMs),
          staleMs: Math.max(20 * 60_000, refreshPolicy.staleMs)
        }),
        fetchTheOddsApiBoardLeague({
          apiKey: theOddsApiKey,
          league: "NFL",
          books,
          startsAfter,
          startsBefore,
          freshMs: Math.max(5 * 60_000, refreshPolicy.freshMs),
          staleMs: Math.max(20 * 60_000, refreshPolicy.staleMs)
        })
      ]);
      const events = mergePropAndBoardEvents(
        props.events,
        board.events
      );
      if (events.length) {
        return {
          source: "The Odds API",
          events,
          cacheStatus: props.cache?.status || "MIXED",
          cacheLayer: props.cache?.layer || "local/upstream",
          servedStale: Boolean(props.cache?.servedStale),
          objectsReturned: 0,
          usage: props.usage || null,
          failures
        };
      }
      failures.push({
        provider: "The Odds API",
        status: 204,
        error: "No usable NFL player props returned"
      });
    } catch (error) {
      failures.push({
        provider: "The Odds API",
        status: Number(error?.status || 502),
        error:
          error instanceof Error
            ? error.message
            : String(error),
        quotaBlocked: Boolean(error?.quotaBlocked)
      });
    }
  }

  const error = new Error(
    "No configured odds provider returned usable NFL player props"
  );
  error.status = failures.some((row) => row.status === 429)
    ? 429
    : 502;
  error.providerFailures = failures;
  throw error;
}

function dateWindow(query) {
  const startsAfter = query.startsAfter
    ? String(query.startsAfter)
    : new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const startsBefore = query.startsBefore
    ? String(query.startsBefore)
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  return { startsAfter, startsBefore };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "GET only" });
  }

  if (req.query.view === 'research') {
    res.setHeader('Cache-Control','no-store');
    let scope;
    try { scope=researchScopeQuery(req.query,'NFL'); }
    catch(error) { return res.status(400).json({error:'INVALID_RESEARCH_SCOPE',reason:error.message,events:[],candidates:[],productionEligible:false}); }
    const options={league:'NFL',requestedBooks:bookmakerQuery(req.query.books),...scope};
    let result=await researchPropsResponse(options);
    const emptyPrimary=result.status===200&&result.body.source==='SportsGameOdds'&&
      result.body.events.length===0&&scope.period==='game';
    if(emptyPrimary||result.status===503&&result.body?.reason==='NFL_RESEARCH_QUOTES_UNAVAILABLE'){
      result=await recoverPropQuotes(result,options);
    }
    if(result.status===200&&result.body.events?.length)await attachRosterLabels(result.body.events,'NFL');
    if(result.status===200&&result.body.source==='SharpAPI'&&result.body.events.length){
      const body=result.body;
      let timer;
      try{
        const candidates=await Promise.race([
          evaluateBackup(body),
          new Promise(resolve=>{timer=setTimeout(()=>resolve([]),37000);})
        ]);
        if(Buffer.byteLength(JSON.stringify(candidates))+Buffer.byteLength(JSON.stringify(body))<3100000)
          body.candidates=candidates;
      }catch{ /* Preserve the backup prices without attaching estimates. */ }
      finally{clearTimeout(timer);}
      body.sameBatchEstimates=true;
    }else if(result.body?.events?.length){
      const events=result.body.events;
      try {
        const schedule=await loadNflSchedule();
        const contexts=await loadEventWeatherContexts(events,{schedule,season:seasonForDate(new Date())});
        for(const event of events)event.weatherRisk=weatherRisk(contexts.get(event));
      } catch {
        for(const event of events)event.weatherRisk=weatherRisk(null);
      }
    }
    if(result.status===200&&result.body.events.length){
      // Share identical research responses only while the original observation is fresh.
      const age=Math.ceil((Date.now()-Date.parse(result.body.generatedAt))/1000);
      if(age>=0&&age<240)res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage='+Math.min(120,240-age)+', must-revalidate');
    }
    return res.status(result.status).json(result.body);
  }
  const apiKey = process.env.SPORTS_ODDS_API_KEY || process.env.Sports_Game_Odds_API;
  const sharpApiKey = process.env.SHARPAPI_KEY;
  const theOddsApiKey = process.env.THE_ODDS_API_KEY;
  if (!apiKey && !sharpApiKey && !theOddsApiKey) {
    return res.status(500).json({
      error:
        "No NFL player-prop odds provider is configured",
      version: PLAYER_PROP_VERSION,
      productionEligible: false
    });
  }

  try {
    const season = Number(req.query.season) || seasonForDate(new Date());
    const books = [...new Set(csv(req.query.books, DEFAULT_BOOKS))].sort();
    const { startsAfter, startsBefore } = dateWindow(req.query);
    const requestedLimit = Math.max(
      1,
      Math.min(100, Number(req.query.limit || 20) || 20)
    );

    const objectPolicy = apiKey
      ? await optimizeSportsGameOddsObjectLimit({
          apiKey,
          requestedLimit,
          defaultLimit: 20,
          priority: "critical"
        })
      : {
          requestedLimit,
          effectiveLimit: requestedLimit,
          priority: "critical",
          pressure: "NOT_CONFIGURED",
          source: "provider_disabled",
          blocked: true
        };
    const refreshPolicy = adaptiveRefreshPolicy({
      startsBefore: req.query.startsBefore ? startsBefore : null,
      priority: "critical",
      now: Date.now()
    });

    const params = new URLSearchParams({
      leagueID: "NFL",
      oddIDs: [...PROP_PATTERNS, ...ENVIRONMENT_PATTERNS].join(","),
      bookmakerID: books.join(","),
      oddsAvailable: "true",
      includeOpenCloseOdds: "true",
      includeAltLines: "true",
      includeOpposingOdds: "true",
      finalized: "false",
      type: "match",
      startsAfter,
      startsBefore,
      limit: String(Math.max(1, objectPolicy.effectiveLimit || 1))
    });

    const providerUrl =
      `https://api.sportsgameodds.com/v2/events?${params.toString()}`;

    const [provider, nflData, playerData] = await Promise.all([
      resolveNflPropProvider({
        researchOnly:req.query.view==='estimates'&&!req.query.books&&!req.query.startsAfter&&!req.query.startsBefore,
        sportsGameOddsKey: apiKey,
        sharpApiKey,
        theOddsApiKey,
        books,
        startsAfter,
        startsBefore,
        refreshPolicy,
        objectPolicy,
        providerUrl
      }),
      loadNflData(season),
      loadNflPlayerData(season)
    ]);

    const {baseline,candidates,eventResults,shadowPlays}=await evaluateProps({provider,nflData,playerData,season});

    res.setHeader(
      "Cache-Control",
      "no-store"
    );
    res.setHeader("X-NFL-Props-Cache", provider.cacheStatus || "MIXED");
    res.setHeader(
      "X-Provider-Cache-Layer",
      provider.cacheLayer || "multi"
    );
    res.setHeader("X-Odds-Provider", provider.source);

    const body = {
      version: PLAYER_PROP_VERSION,
      generatedAt: new Date().toISOString(),
      sport: "FOOTBALL",
      league: "NFL",
      season,
      productionEligible: false,
      productionWeight: 0,
      modelState: "SHADOW_ONLY",
      oddsProvider: provider.source,
      providerFailures: provider.failures || [],
      calibrationState: "DEVELOPMENT_CALIBRATED_HOLDOUT_LOCKED",
      methodology: {
        marketFirst: true,
        distinctBookLines: true,
        pointInTimeGuard: true,
        weatherPolicy:'Research only. Four hours of wind, gusts and precipitation. Weather holds override passing and receiving overs. Receptions and rushing estimates remain baseline-only.',
        projectionFlow:
          "rolling player baseline -> validated residual adjustment from team plays/pass-rush split/player role/opponent/weather -> distribution",
        liveSources: [
          "nflverse weekly player stats",
          "PFR snap counts via nflverse",
          "NFL Next Gen Stats via nflverse",
          "timestamped nflverse depth charts",
          "current-season nflverse injury/practice reports (evidence only; final inactives are separate)",
          "SportsGameOdds sharp/player prop prices",
          "Open-Meteo outdoor forecasts"
        ],
        excludedLiveFeatures: [
          "nflverse participation/route data (postseason-only for 2023+)",
          "quantitative injury adjustments (not validated)"
        ],
        provisionalQualityWeights: {
          A: 0.35,
          B: 0.20,
          C: 0.10,
          D: 0
        },
        calibratedResidualWeights: {
          passing_yards: 0.25,
          passing_touchdowns: 0,
          rushing_yards: 0,
          receiving_receptions: 0,
          receiving_yards: 0.90
        },
        calibratedMarketShrinkage: {
          passing_yards: 0,
          passing_touchdowns: 0,
          rushing_yards: 0,
          receiving_receptions: 0,
          receiving_yards: 0
        },
        calibrationFinding:
          "2024 split-development validation accepted a 0.25 opportunity residual for passing yards and 0.90 for receiving yards. Passing TDs, rushing yards, and receptions remain baseline-only. Market influence remains locked to zero until historical sharp prop prices are available.",
        promotionPolicy:
          "No production influence until a revised challenger is calibrated on development data and then clears untouched holdout validation against historical sharp prop prices."
      },
      playerMarkets: PLAYER_MARKETS,
      books,
      sourceHealth: {
        ...playerData.sourceHealth,
        teamModel: nflData.sourceHealth,
        provider: {
          source: provider.source,
          chain: [
            "SportsGameOdds",
            "SharpAPI",
            "The Odds API"
          ],
          status: provider.cacheStatus,
          layer: provider.cacheLayer,
          servedStale: Boolean(provider.servedStale),
          failures: provider.failures || [],
          usage: provider.usage || null
        }
      },
      leagueBaseline: baseline,
      eventCount: eventResults.length,
      playerMarketCount: eventResults.reduce(
        (sum, event) => sum + event.players.length,
        0
      ),
      candidateCount: candidates.length,
      shadowPlayCount: shadowPlays.length,
      shadowPlays,
      candidates,
      events: eventResults,
      refreshPolicy,
      objectOptimization: {
        ...objectPolicy,
        objectsReturned:
          provider.source === "SportsGameOdds" &&
          provider.cacheLayer === "upstream"
            ? provider.objectsReturned || 0
            : 0,
        activeProvider: provider.source
      }
    };
    if (req.query.view === 'estimates') {
      // Same frozen calculations and exact quote candidates; omit the repeated
      // per-event/player analysis that the comparison workspace does not use.
      const {events, shadowPlays, methodology, leagueBaseline, ...estimates} = body;
      const profile=snapProfiles(playerData,nflData.schedule,new Date().toISOString());
      const lookup=new Map(provider.events.map(event=>[event.eventID,event]));
      const workloads=new Map();
      for(const candidate of estimates.candidates){
        const event=lookup.get(candidate.eventID);
        const key=JSON.stringify([candidate.eventID,candidate.startsAt,candidate.playerName,candidate.statID]);
        if(!event||workloads.has(key))continue;
        const sample=profile(event,candidate);
        if(sample)workloads.set(key,sample);
      }
      if(workloads.size)estimates.workloads=Object.fromEntries(workloads);
      if(provider.source==='SharpAPI'&&estimates.candidates.length)
        res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=45, must-revalidate');
      return res.status(200).json(estimates);
    }
    return res.status(200).json(body);
  } catch (error) {
    return res.status(Number(error?.status || 500)).json({
      error: error instanceof Error ? error.message : String(error),
      version: PLAYER_PROP_VERSION,
      productionEligible: false,
      productionWeight: 0,
      modelState: "SHADOW_ONLY",
      providerFailures: error?.providerFailures || []
    });
  }
}


async function evaluateProps({provider,nflData,playerData,season,weatherByEvent}){
    const events = provider.events || [];

    const teams = new Set();
    for (const event of events) {
      for (const side of ["home", "away"]) {
        const team = normalizeTeam(
          event?.matchup?.[side]?.name || event?.matchup?.[side]?.short
        );
        if (team) teams.add(team);
      }
    }
    for (const row of nflData.stats || []) {
      if ([season, season - 1].includes(Number(row.season)) && row.team) {
        teams.add(row.team);
      }
    }

    const snapshots = new Map();
    for (const team of teams) {
      snapshots.set(
        team,
        teamSnapshot(
          nflData.schedule,
          nflData.stats,
          season,
          team
        )
      );
    }
    const baseline = leagueBaselines([...snapshots.values()]);

    const eventResults = [];
    const candidates = [];
    const projectionInputIndex = createProjectionInputIndex({
      schedule: nflData.schedule,
      playerStats: playerData.playerStats,
      snapCounts: playerData.snapCounts,
      ngs: playerData.ngs,
      depthCharts: nflData.depthCharts
    });

    const weatherContexts = weatherByEvent ?? await loadEventWeatherContexts(events, {
      schedule: nflData.schedule, season
    });
    for (const event of events) {
      const weatherContext = weatherContexts.get(event);

      const playerResults = [];
      const projectOpportunity = createEventOpportunityProjector({
        event,
        schedule: nflData.schedule,
        season,
        playerStats: playerData.playerStats,
        snapCounts: playerData.snapCounts,
        ngs: playerData.ngs,
        depthCharts: nflData.depthCharts,
        projectionInputIndex,
        injuryData: nflData.injuryData,
        asOf: new Date(Date.now()).toISOString(),
        weatherContext
      });
      for (const prop of event.props) {
        const eventTeams = [
          normalizeTeam(
            event?.matchup?.home?.name || event?.matchup?.home?.short
          ),
          normalizeTeam(
            event?.matchup?.away?.name || event?.matchup?.away?.short
          )
        ].filter(Boolean);
        const identity = projectionInputIndex.identity(
          prop.playerName,
          eventTeams
        );
        const effectiveTeam =
          prop.teamSide === "home"
            ? normalizeTeam(
                event?.matchup?.home?.name ||
                event?.matchup?.home?.short
              )
            : prop.teamSide === "away"
              ? normalizeTeam(
                  event?.matchup?.away?.name ||
                  event?.matchup?.away?.short
                )
              : identity.team;
        const opponent = eventTeams.find(
          (team) => team !== effectiveTeam
        );
        const providerTeam =
          prop.teamSide === "home"
            ? eventTeams.find((team) =>
                team === normalizeTeam(
                  event?.matchup?.home?.name ||
                  event?.matchup?.home?.short
                )
              )
            : prop.teamSide === "away"
              ? eventTeams.find((team) =>
                  team === normalizeTeam(
                    event?.matchup?.away?.name ||
                    event?.matchup?.away?.short
                  )
                )
              : null;
        const opportunity = projectOpportunity({
          playerName: prop.playerName,
          preferredTeam: providerTeam,
          preferredPosition: prop.playerPosition,
          opponentSnapshot: opponent ? snapshots.get(opponent) : null
        });

        if(provider.review){
          const evidence=opportunity.featureAvailability?.injuries;
          const player=provider.review.get(prop);
          const report=evidence?.status==='REPORT_OBSERVED'?
            evidence.reportStatus||evidence.practiceStatus||'Report observed':null;
          if(report)player.reportStatus=report;
          player.review={quality:opportunity.dataQuality,games:opportunity.historyGames,
            team:opportunity.team,rosterTeam:player.rosterLabel?normalizeTeam(player.rosterLabel.team):null,report};
        }
        const graded = gradePropMarket(prop, opportunity);
        if(provider.backupResearch)graded.push(...singlePriceEstimates(prop,opportunity));
        candidates.push(
          ...graded.map((candidate) => ({
            eventID: event.eventID,
            startsAt: event.startsAt,
            away: event.matchup.away.name,
            home: event.matchup.home.name,
            ...candidate,
            ...(provider.review?{review:provider.review.get(prop).review}:{}),
            ...(provider.backupResearch?{lineType:prop.lineType,projectedMean:opportunity.projections?.[prop.statID]?.mean}:{})
          }))
        );

        playerResults.push({
          prop,
          opportunity,
          candidates: graded
        });
      }

      eventResults.push({
        eventID: event.eventID,
        startsAt: event.startsAt,
        matchup: event.matchup,
        markets: event.markets,
        weather: weatherContext,
        players: playerResults
      });
    }

    candidates.sort((a, b) => {
      const rank = { PLAY: 0, WATCH: 1, PASS: 2 };
      const statusDiff =
        (rank[a.shadowStatus] ?? 9) - (rank[b.shadowStatus] ?? 9);
      if (statusDiff) return statusDiff;
      return (b.evPct ?? -999) - (a.evPct ?? -999);
    });

    const shadowPlays = candidates.filter(
      (candidate) => candidate.shadowStatus === "PLAY"
    );

    return {baseline,candidates,eventResults,shadowPlays};
}

// Price and grade the same pregame batch. A failed model cannot erase prices.
// A main and an alternate view may open simultaneously. Share only the
// in-flight CSV reads. Quotes, probabilities and game contexts stay separate.
const pendingInputs=new Map();
function researchInputs(season){
 if(!pendingInputs.has(season)){
  const pending=Promise.all([loadNflData(season),loadNflPlayerData(season)])
   .finally(()=>pendingInputs.delete(season));
  pendingInputs.set(season,pending);
 }
 return pendingInputs.get(season);
}
async function evaluateBackup(body){
  const season=seasonForDate(new Date());
  const events=body.events.map(({players,...event})=>({...event,props:players.map(p=>p.prop)}));
  const [nflData,playerData]=await researchInputs(season);
  const weatherByEvent=await loadEventWeatherContexts(events,{schedule:nflData.schedule,season});
  events.forEach((event,i)=>{body.events[i].weatherRisk=weatherRisk(weatherByEvent.get(event));});
  const review=new Map(body.events.flatMap(e=>e.players.map(p=>[p.prop,p])));
  const {candidates}=await evaluateProps({provider:{events,backupResearch:true,review},nflData,playerData,season,weatherByEvent});
  const profile=snapProfiles(playerData,nflData.schedule,new Date().toISOString());
  for(const event of body.events)for(const player of event.players)player.workloadSample=profile(event,player.prop);
  await recoverNflHistory(body.events,candidates,season,{stats:playerData.playerStats,schedule:nflData.schedule}).catch(()=>{});
  const validation=body.validation={checked:candidates.length,retained:0,participationConfirmed:false};
  for(const player of review.values())delete player.review;
  return candidates.filter(c=>{
    const reason=screenNflEstimate(c,c.review);
    if(reason){validation[reason]=(validation[reason]||0)+1;return false;}
    validation.retained++;
    return c.productionEligible===false;
  })
    .map(({eventID,startsAt,away,home,playerName,playerID,statID,book,line,lineType,side,odds,updatedAt,rawIndependentProbability,projectedMean})=>({
       eventID,startsAt,away,home,playerName,playerID,statID,book,line,lineType,side,odds,updatedAt,rawIndependentProbability,
       reason:(Number.isFinite(projectedMean)?'Projected '+statID.replaceAll('_',' ')+' · '+projectedMean.toFixed(1)+' vs line '+line+'. ':'NFL player estimate. ')+
         'Roster matched. Research only. No spread or total adjustment. Availability unverified.',
       productionEligible:false,productionWeight:0
    }));
}
