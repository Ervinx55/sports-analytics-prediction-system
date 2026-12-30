import weatherChecks from '../handlers/nflweather.js';
import {
  leagueBaselines,
  loadNflData,
  loadNflSchedule,
  loadWeatherContext,
  normalizeTeam,
  projectEvent,
  seasonForDate,
  teamSnapshot
} from "../lib/nfl-model.js";
import { buildTeamScoringContext, nflStart } from "../lib/team-scoring-context.js";

const DEFAULT_BOARD_URL =
  "https://sports-analytics-prediction-system-tau.vercel.app/api/board";
const BOOKS = [
  "draftkings",
  "fanduel",
  "betmgm",
  "caesars"
];

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    cache: "no-store"
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { error: text.slice(0, 500) };
  }
  if (!response.ok) {
    throw new Error(
      `${response.status} ${url}: ${JSON.stringify(body).slice(0, 500)}`
    );
  }
  return body;
}

function dateWindow(query) {
  // Coalesce default board reads without altering explicitly requested windows.
  const windowStart = Math.floor(Date.now() / 60000) * 60000;
  const startsAfter = query.startsAfter
    ? String(query.startsAfter)
    : new Date(windowStart - 60 * 60 * 1000).toISOString();
  const startsBefore = query.startsBefore
    ? String(query.startsBefore)
    : new Date(windowStart + 7 * 24 * 60 * 60 * 1000).toISOString();
  return { startsAfter, startsBefore };
}

// Historical scoring can render before board, depth, injury and weather requests finish.
export function upcomingScoring(schedule, now) {
  const season = seasonForDate(new Date(now));
  const cutoffAt = new Date(now).toISOString();
  const games = [];
  const seen = new Set();
  for (const g of schedule) {
    if (+g.season !== season || g.game_type !== 'REG' || seen.has(g.game_id)) continue;
    const startsAt = nflStart(g);
    const ms = Date.parse(startsAt);
    if (!(ms > now && ms <= now + 7 * 86400000)) continue;
    const event = {eventId:g.game_id,season,startsAt,home:{teamId:g.home_team},away:{teamId:g.away_team}};
    const context = buildTeamScoringContext({sport:'NFL',event,games:schedule,cutoffAt});
    if (![context.home,context.away].every(side=>side.windows[0].gameCount)) continue;
    seen.add(g.game_id);
    games.push({startsAt,context});
  }
  return {generatedAt:cutoffAt,games:games.sort((a,b)=>a.startsAt.localeCompare(b.startsAt))};
}

export default async function handler(req, res) {
  if(req.headers?.["user-agent"]==="vercel-cron/1.0")return weatherChecks(req,res);
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "GET only" });
  }

  try {
    if (req.query.view === 'scoring') {
      const body = upcomingScoring(await loadNflSchedule(), Date.now());
      res.setHeader('Cache-Control','no-store');
      if (body.games.length) res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=120, must-revalidate');
      return res.status(200).json(body);
    }
    const season = Number(req.query.season) || seasonForDate(new Date());
    const { startsAfter, startsBefore } = dateWindow(req.query);
    const boardUrl = process.env.EDGE_LAB_BOARD_URL || DEFAULT_BOARD_URL;
    const boardQuery = new URLSearchParams({
      leagues: "NFL",
      books: BOOKS.join(","),
      startsAfter,
      startsBefore
    });
    const [board, nflData] = await Promise.all([
      fetchJson(`${boardUrl}?${boardQuery.toString()}`),
      loadNflData(season, {quarterbacksOnly:true})
    ]);

    const events = (board.events || [])
      .filter((event) => event.league === "NFL");

    const teams = new Set();
    for (const event of events) {
      const away = normalizeTeam(
        event?.matchup?.away?.name || event?.matchup?.away?.short
      );
      const home = normalizeTeam(
        event?.matchup?.home?.name || event?.matchup?.home?.short
      );
      if (away) teams.add(away);
      if (home) teams.add(home);
    }

    // Include all teams represented in the stats feed so z-scores are league
    // relative rather than only relative to the current slate.
    for (const row of nflData.stats) {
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

    const weatherEntries = await Promise.all(
      events.map(async (event) => {
        const home = normalizeTeam(
          event?.matchup?.home?.name || event?.matchup?.home?.short
        );
        if (!home) return [event.eventID, null];
        const weather = await loadWeatherContext({
          event,
          schedule: nflData.schedule,
          season,
          homeTeam: home
        });
        return [event.eventID, weather];
      })
    );
    const weatherByEvent = new Map(weatherEntries);

    // Index once. Retain every observation and rank for freshness and conflict checks.
    const qbs = new Map();
    for (const row of nflData.depthCharts) {
      const team = normalizeTeam(row.team);
      if (!qbs.has(team)) qbs.set(team, []);
      qbs.get(team).push(row);
    }
    const projections = events.map((event) => {
      const projection = projectEvent({
        event,
        schedule: nflData.schedule,
        stats: nflData.stats,
        depthCharts: ['home','away'].flatMap(side=>{
          const team = event.matchup?.[side];
          return qbs.get(normalizeTeam(team?.name || team?.short)) || [];
        }),
        snapshots,
        baseline,
        season,
        weatherContext: weatherByEvent.get(event.eventID) || null,
        injuryData: nflData.injuryData,
        sourceHealth: nflData.sourceHealth
      });
      return {...projection,teamScoringContext:buildTeamScoringContext({
        sport:'NFL',event:{eventId:event.eventID,startsAt:event.startsAt,season,
          home:{teamId:projection.matchup?.home?.nflverse,teamName:event.matchup?.home?.name},
          away:{teamId:projection.matchup?.away?.nflverse,teamName:event.matchup?.away?.name}},
        games:nflData.schedule,cutoffAt:projection.forecastReadiness?.asOf || new Date(Date.now()).toISOString(),
        // loadNflData may serve cached text and does not expose its original receipt.
        observedAt:null
      })};
    });

    const markets = projections
      .filter((projection) => projection.available)
      .flatMap((projection) =>
        projection.markets.map((market) => ({
          eventID: projection.eventID,
          startsAt: projection.startsAt,
          away: projection.matchup.away.name,
          home: projection.matchup.home.name,
          forecastReadiness: projection.forecastReadiness,
          teamScoringContext: projection.teamScoringContext,
          ...market
        }))
      )
      .sort((a, b) => {
        if (a.shadowStatus !== b.shadowStatus) {
          return a.shadowStatus === "PLAY" ? -1 : 1;
        }
        return (b.evPct ?? -999) - (a.evPct ?? -999);
      });

    const shadowPlays = markets.filter(
      (market) => market.shadowStatus === "PLAY"
    );

    res.setHeader(
      "Cache-Control",
      "no-store"
    );
    if(!Object.keys(req.query).length&&projections.length&&markets.length)
      res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=90, must-revalidate');
    return res.status(200).json({
      version: "NFL Team Markets v3-shadow",
      generatedAt: new Date().toISOString(),
      sport: "FOOTBALL",
      league: "NFL",
      season,
      productionEligible: false,
      productionWeight: 0,
      methodology: {
        currentMarketAnchor: true,
        currentSeasonEvidenceWeight:
          "Independent weight starts at 25% and rises 3 points per shared current-season game, capped at 50%.",
        teamFeatures: [
          "recent scoring margin",
          "offensive EPA/play",
          "defensive EPA/play allowed",
          "offensive yards/play",
          "defensive yards/play allowed",
          "turnover margin",
          "rest differential",
          "home/neutral site",
          "QB continuity and current depth-chart agreement",
          "roof / temperature / wind / precipitation environment"
        ],
        simulationIterations: 20000,
        dataSources: [
          "Edge Lab sharp market board",
          "nflverse schedule/game data",
          "nflverse weekly team statistics",
          "nflverse daily depth charts",
          "nflverse current-season injury/practice reports (experimental team adjustments)",
          "Open-Meteo outdoor forecasts"
        ],
        injuryPolicy:
          "Current-season injury/practice reports are matched by season, week, team and GSIS player ID. Experimental pre-blend adjustment per Out/Doubtful player is 0.3/0.2 points lost on offense or conceded on defense, capped at 1.2 per unit. Requires a recent file timestamp or exact CBS agreement. Questionable, practice-only and conflicting reports are excluded. Final inactives remain unverified.",
        quarterbackReadinessPolicy:
          "Current forecasts require one schedule game matching both teams, season and the America/New_York source date, with the schedule QB and one unambiguous daily depth-chart QB1 agreeing. Dated depth evidence must be at or before both forecast time and kickoff, and no more than 48 hours old at that cutoff. Missing, stale, ambiguous or conflicting evidence blocks the forecast; source agreement does not confirm final actives.",
        calibration:
          "2024 selected market-specific shrinkage; 2025 was untouched. Moneyline/spread are market-only, totals use 25% of the dynamic independent contribution."
      },
      sourceHealth: nflData.sourceHealth,
      marketBooks: BOOKS,
      boardProviderCache: board.providerCache ?? null,
      eventCount: projections.length,
      availableEventCount: projections.filter(
        (projection) => projection.available
      ).length,
      marketCount: markets.length,
      shadowPlayCount: shadowPlays.length,
      shadowPlays,
      markets,
      events: projections
    });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
      version: "NFL Team Markets v3-shadow",
      productionEligible: false
    });
  }
}
