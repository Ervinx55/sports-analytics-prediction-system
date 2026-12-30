import {dueCheckpoint} from './nfl-kickoff.js';
import {nflWeatherStore} from './provider-protection.js';
import {gameWindow,weatherRisk} from './nfl-weather.js';
import { injuryImpact } from './nfl-injury-impact.js';
import { loadNflInjuryData, nflInjuryEvidence, nflInjurySourceHealth } from './nfl-injury-evidence.js';

const NFLVERSE_GAMES_URL =
  "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const NFLVERSE_STATS_URL = (season) =>
  `https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_${season}.csv`;
const NFLVERSE_DEPTH_CHART_URL = (season) =>
  `https://github.com/nflverse/nflverse-data/releases/download/depth_charts/depth_charts_${season}.csv`;
const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const NFL_MARKET_SHRINKAGE = Object.freeze({
  moneyline: 0,
  spread: 0,
  total: 0.25
});
const NFL_CALIBRATION_VERSION = "NFL Market Shrinkage Calibration v1";

const STADIUM_COORDINATES = {
  ARI: [33.528, -112.263],
  ATL: [33.755, -84.401],
  BAL: [39.278, -76.623],
  BUF: [42.774, -78.787],
  CAR: [35.226, -80.853],
  CHI: [41.862, -87.617],
  CIN: [39.095, -84.516],
  CLE: [41.506, -81.699],
  DAL: [32.748, -97.093],
  DEN: [39.744, -105.020],
  DET: [42.340, -83.046],
  GB: [44.501, -88.062],
  HOU: [29.685, -95.411],
  IND: [39.760, -86.164],
  JAX: [30.324, -81.637],
  KC: [39.049, -94.484],
  LV: [36.090, -115.184],
  LAC: [33.953, -118.339],
  LA: [33.953, -118.339],
  MIA: [25.958, -80.239],
  MIN: [44.974, -93.258],
  NE: [42.091, -71.264],
  NO: [29.951, -90.081],
  NYG: [40.813, -74.074],
  NYJ: [40.813, -74.074],
  PHI: [39.901, -75.168],
  PIT: [40.447, -80.016],
  SF: [37.403, -121.970],
  SEA: [47.595, -122.332],
  TB: [27.976, -82.503],
  TEN: [36.166, -86.771],
  WAS: [38.908, -76.864]
};

const TEAM_ALIASES = new Map(Object.entries({
  arizonacardinals: "ARI", aricardinals: "ARI", ari: "ARI",
  atlantafalcons: "ATL", atl: "ATL",
  baltimoreravens: "BAL", bal: "BAL",
  buffalobills: "BUF", buf: "BUF",
  carolinapanthers: "CAR", car: "CAR",
  chicagobears: "CHI", chi: "CHI",
  cincinnatibengals: "CIN", cin: "CIN",
  clevelandbrowns: "CLE", cle: "CLE",
  dallascowboys: "DAL", dal: "DAL",
  denverbroncos: "DEN", den: "DEN",
  detroitlions: "DET", det: "DET",
  greenbaypackers: "GB", gb: "GB", gnb: "GB",
  houstontexans: "HOU", hou: "HOU",
  indianapoliscolts: "IND", ind: "IND",
  jacksonvillejaguars: "JAX", jac: "JAX", jax: "JAX",
  kansascitychiefs: "KC", kc: "KC",
  lasvegasraiders: "LV", lv: "LV", oak: "LV",
  losangeleschargers: "LAC", lac: "LAC",
  losangelesrams: "LA", lar: "LA", la: "LA",
  miamidolphins: "MIA", mia: "MIA",
  minnesotavikings: "MIN", min: "MIN",
  newenglandpatriots: "NE", ne: "NE",
  neworleanssaints: "NO", no: "NO",
  newyorkgiants: "NYG", nyg: "NYG",
  newyorkjets: "NYJ", nyj: "NYJ",
  philadelphiaeagles: "PHI", phi: "PHI",
  pittsburghsteelers: "PIT", pit: "PIT",
  sanfrancisco49ers: "SF", sf: "SF",
  seattleseahawks: "SEA", sea: "SEA",
  tampabaybuccaneers: "TB", tb: "TB",
  tennesseetitans: "TEN", ten: "TEN",
  washingtoncommanders: "WAS", was: "WAS"
}));

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function number(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(String(value).replace("+", ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeTeam(value) {
  const key = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return TEAM_ALIASES.get(key) || null;
}

function americanToProbability(odds) {
  const o = number(odds);
  if (o === null || o === 0) return null;
  return o > 0 ? 100 / (o + 100) : -o / (-o + 100);
}

function americanToDecimal(odds) {
  const o = number(odds);
  if (o === null || o === 0) return null;
  return o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o);
}

function noVigProbability(sideOdds, opponentOdds) {
  const a = americanToProbability(sideOdds);
  const b = americanToProbability(opponentOdds);
  if (a === null || b === null || a + b <= 0) return null;
  return a / (a + b);
}

function expectedValue(probability, odds) {
  const decimal = americanToDecimal(odds);
  if (probability === null || decimal === null) return null;
  return probability * decimal - 1;
}

function parseCsv(text, quarterbacksOnly = false) {
  // Filter before building objects. The daily depth file can exceed 900k rows.
  let positionColumns;
  function accept(values) {
    if (quarterbacksOnly !== true || !rows.length) return true;
    positionColumns ??= ['pos_abb','pos_name','position'].map(k => rows[0].lastIndexOf(k));
    const [abb, name, position] = positionColumns;
    return (values[abb] || values[name] || values[position] || '').toUpperCase() === 'QB';
  }
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      if (accept(row)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    if (accept(row)) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1)
    .filter((values) => values.some((value) => value !== ""))
    .map((values) => Object.fromEntries(
      headers.map((header, index) => [header, values[index] ?? ""])
    ));
}

function cacheState() {
  if (!globalThis.__edgeLabNflDataCache) {
    globalThis.__edgeLabNflDataCache = new Map();
  }
  return globalThis.__edgeLabNflDataCache;
}

function retryableFetchStatus(status) {
  return (
    status === 0 ||
    status === 408 ||
    status === 429 ||
    status >= 500
  );
}

async function fetchWithRetry(url, options, attempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(45_000)
      });
      if (!response.ok) {
        const error = new Error(`${response.status} fetching ${url}`);
        error.status = response.status;
        throw error;
      }
      return response;
    } catch (error) {
      lastError = error;
      const status = Number(error?.status || 0);
      if (!retryableFetchStatus(status) || attempt === attempts) break;
      await new Promise((resolve) =>
        setTimeout(resolve, 750 * attempt)
      );
    }
  }
  throw lastError || new Error(`Failed fetching ${url}`);
}

async function fetchTextCached(url, ttlMs = 15 * 60 * 1000) {
  const cache = cacheState();
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && now - hit.at < ttlMs) return hit.text;

  const response = await fetchWithRetry(url, {
    headers: { accept: "text/csv,*/*" },
    cache: "no-store"
  });
  const text = await response.text();
  cache.set(url, { at: Date.now(), text });
  return text;
}

async function fetchJsonCached(url, ttlMs = 10 * 60 * 1000) {
  const cache = cacheState();
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && now - hit.at < ttlMs) return hit.json;

  const response = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(5500), cache: "no-store"
  });
  if(!response.ok)throw Error('Weather feed unavailable');
  const json = await response.json();
  cache.set(url, { at: Date.now(), json });
  return json;
}

function seasonForDate(date = new Date()) {
  const month = date.getUTCMonth() + 1;
  return month === 1 ? date.getUTCFullYear() - 1 : date.getUTCFullYear();
}

function weightedAverage(items, getter) {
  let numerator = 0;
  let denominator = 0;
  for (const item of items) {
    const value = getter(item);
    if (!Number.isFinite(value)) continue;
    numerator += item.weight * value;
    denominator += item.weight;
  }
  return denominator > 0 ? numerator / denominator : null;
}

function standardize(value, mean, sd) {
  if (!Number.isFinite(value) || !Number.isFinite(mean) || !(sd > 0)) {
    return 0;
  }
  return (value - mean) / sd;
}

function mean(values) {
  const usable = values.filter(Number.isFinite);
  if (!usable.length) return 0;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}

function sd(values) {
  const usable = values.filter(Number.isFinite);
  if (usable.length < 2) return 1;
  const m = mean(usable);
  const variance = usable.reduce(
    (sum, value) => sum + (value - m) ** 2,
    0
  ) / (usable.length - 1);
  return Math.sqrt(variance) || 1;
}

function teamGameHistory(
  schedule,
  season,
  team,
  beforeDate = null
) {
  const completed = schedule
    .filter((game) => {
      const gameSeason = number(game.season);
      if (![season, season - 1].includes(gameSeason)) return false;
      if (String(game.game_type || "") !== "REG") return false;
      if (![game.away_team, game.home_team].includes(team)) return false;
      if (
        beforeDate &&
        String(game.gameday || "") >= String(beforeDate)
      ) {
        return false;
      }
      return number(game.away_score) !== null && number(game.home_score) !== null;
    })
    .sort((a, b) => String(b.gameday).localeCompare(String(a.gameday)))
    .slice(0, 12);

  return completed.map((game, index) => {
    const home = game.home_team === team;
    const pointsFor = number(home ? game.home_score : game.away_score);
    const pointsAgainst = number(home ? game.away_score : game.home_score);
    const currentSeason = number(game.season) === season;
    const recency = Math.exp(-0.16 * index);
    return {
      gameId: game.game_id,
      season: number(game.season),
      week: number(game.week),
      pointsFor,
      pointsAgainst,
      margin: pointsFor - pointsAgainst,
      total: pointsFor + pointsAgainst,
      weight: recency * (currentSeason ? 1 : 0.45)
    };
  });
}

function rowPlays(row) {
  const attempts = number(row.attempts) ?? 0;
  const sacks = number(row.sacks_suffered) ?? 0;
  const carries = number(row.carries) ?? 0;
  return Math.max(1, attempts + sacks + carries);
}

function rowOffense(row) {
  const plays = rowPlays(row);
  const passingEpa = number(row.passing_epa) ?? 0;
  const rushingEpa = number(row.rushing_epa) ?? 0;
  const passYards = number(row.passing_yards) ?? 0;
  const rushYards = number(row.rushing_yards) ?? 0;
  const interceptions = number(row.passing_interceptions) ?? 0;
  const fumblesLost =
    number(row.fumbles_lost) ??
    ((number(row.rushing_fumbles_lost) ?? 0) +
      (number(row.receiving_fumbles_lost) ?? 0));
  return {
    epaPerPlay: (passingEpa + rushingEpa) / plays,
    yardsPerPlay: (passYards + rushYards) / plays,
    turnovers: interceptions + fumblesLost,
    plays
  };
}

function teamStatHistory(
  allRows,
  season,
  team,
  beforeWeek = null
) {
  const candidates = allRows
    .filter((row) => {
      const rowSeason = number(row.season);
      if (
        ![season, season - 1].includes(rowSeason) ||
        String(row.season_type || "") !== "REG" ||
        row.team !== team
      ) {
        return false;
      }
      if (
        rowSeason === season &&
        beforeWeek !== null &&
        (number(row.week) ?? 999) >= beforeWeek
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const seasonDiff = (number(b.season) ?? 0) - (number(a.season) ?? 0);
      if (seasonDiff) return seasonDiff;
      return (number(b.week) ?? 0) - (number(a.week) ?? 0);
    })
    .slice(0, 12);

  const byGameTeam = new Map(
    allRows.map((row) => [`${row.game_id}|${row.team}`, row])
  );

  return candidates.map((row, index) => {
    const currentSeason = number(row.season) === season;
    const offense = rowOffense(row);
    const opponent = byGameTeam.get(`${row.game_id}|${row.opponent_team}`);
    const opponentOffense = opponent ? rowOffense(opponent) : null;
    const recency = Math.exp(-0.16 * index);
    return {
      ...offense,
      opponentEpaPerPlay: opponentOffense?.epaPerPlay ?? null,
      opponentYardsPerPlay: opponentOffense?.yardsPerPlay ?? null,
      opponentTurnovers: opponentOffense?.turnovers ?? null,
      season: number(row.season),
      week: number(row.week),
      weight: recency * (currentSeason ? 1 : 0.45)
    };
  });
}

function teamSnapshot(
  schedule,
  stats,
  season,
  team,
  options = {}
) {
  const games = teamGameHistory(
    schedule,
    season,
    team,
    options.beforeDate || null
  );
  const statRows = teamStatHistory(
    stats,
    season,
    team,
    options.beforeWeek ?? null
  );
  const currentGames = games.filter((game) => game.season === season);

  const pointsFor = weightedAverage(games, (game) => game.pointsFor);
  const pointsAgainst = weightedAverage(games, (game) => game.pointsAgainst);
  const margin = weightedAverage(games, (game) => game.margin);
  const total = weightedAverage(games, (game) => game.total);
  const offEpa = weightedAverage(statRows, (row) => row.epaPerPlay);
  const defEpaAllowed = weightedAverage(
    statRows,
    (row) => row.opponentEpaPerPlay
  );
  const offYpp = weightedAverage(statRows, (row) => row.yardsPerPlay);
  const defYppAllowed = weightedAverage(
    statRows,
    (row) => row.opponentYardsPerPlay
  );
  const turnoverMargin = weightedAverage(
    statRows,
    (row) => {
      if (!Number.isFinite(row.opponentTurnovers)) return null;
      return row.opponentTurnovers - row.turnovers;
    }
  );

  return {
    team,
    currentSeasonGames: currentGames.length,
    historicalGames: games.length,
    statGames: statRows.length,
    pointsFor,
    pointsAgainst,
    margin,
    total,
    offEpa,
    defEpaAllowed,
    offYpp,
    defYppAllowed,
    turnoverMargin
  };
}

function leagueBaselines(snapshots) {
  const fields = [
    "pointsFor",
    "pointsAgainst",
    "margin",
    "offEpa",
    "defEpaAllowed",
    "offYpp",
    "defYppAllowed",
    "turnoverMargin"
  ];
  const out = {};
  for (const field of fields) {
    const values = snapshots.map((row) => row[field]).filter(Number.isFinite);
    out[field] = { mean: mean(values), sd: sd(values) };
  }
  return out;
}

function teamPower(snapshot, baseline) {
  const scoring = standardize(
    snapshot.margin,
    baseline.margin.mean,
    baseline.margin.sd
  );
  const offenseEpa = standardize(
    snapshot.offEpa,
    baseline.offEpa.mean,
    baseline.offEpa.sd
  );
  const defenseEpa = -standardize(
    snapshot.defEpaAllowed,
    baseline.defEpaAllowed.mean,
    baseline.defEpaAllowed.sd
  );
  const offenseYpp = standardize(
    snapshot.offYpp,
    baseline.offYpp.mean,
    baseline.offYpp.sd
  );
  const defenseYpp = -standardize(
    snapshot.defYppAllowed,
    baseline.defYppAllowed.mean,
    baseline.defYppAllowed.sd
  );
  const turnovers = standardize(
    snapshot.turnoverMargin,
    baseline.turnoverMargin.mean,
    baseline.turnoverMargin.sd
  );

  const composite =
    0.26 * offenseEpa +
    0.24 * defenseEpa +
    0.22 * scoring +
    0.10 * offenseYpp +
    0.10 * defenseYpp +
    0.08 * turnovers;

  return {
    composite,
    components: {
      offenseEpa,
      defenseEpa,
      scoring,
      offenseYpp,
      defenseYpp,
      turnovers
    }
  };
}


function normalizePlayerName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function latestPriorQb(schedule, season, team, currentGame) {
  const cutoff = String(currentGame?.gameday || "9999-99-99");
  const games = schedule
    .filter((game) => {
      const gameSeason = number(game.season);
      return (
        [season, season - 1].includes(gameSeason) &&
        String(game.game_type || "") === "REG" &&
        String(game.gameday || "") < cutoff &&
        [game.away_team, game.home_team].includes(team) &&
        number(game.away_score) !== null &&
        number(game.home_score) !== null
      );
    })
    .sort((a, b) => String(b.gameday).localeCompare(String(a.gameday)));

  const game = games[0];
  if (!game) return null;
  return game.home_team === team
    ? game.home_qb_name || null
    : game.away_qb_name || null;
}

function latestDepthChartQb(depthCharts, team) {
  const rows = (depthCharts || [])
    .filter((row) => {
      const rowTeam = normalizeTeam(row.team);
      const position = String(
        row.pos_abb || row.pos_name || row.position || ""
      ).toUpperCase();
      return rowTeam === team && position === "QB";
    })
    .sort((a, b) => {
      const dateDiff = String(b.dt || "").localeCompare(String(a.dt || ""));
      if (dateDiff) return dateDiff;
      return (number(a.pos_rank) ?? 999) - (number(b.pos_rank) ?? 999);
    });

  if (!rows.length) return null;
  const latestDate = rows[0].dt || null;
  const latestRows = latestDate
    ? rows.filter((row) => row.dt === latestDate)
    : rows;
  const qb1 = latestRows
    .sort(
      (a, b) =>
        (number(a.pos_rank) ?? 999) - (number(b.pos_rank) ?? 999)
    )[0];
  return qb1?.player_name || qb1?.full_name || null;
}

// Input freshness policy for the daily feed, not a calibrated model weight.
// Historical replays retain their original availability-disabled semantics.
const QB_DEPTH_CHART_MAX_AGE_HOURS = 48;

function currentDepthChartQb(depthCharts, team, startsAt, asOf) {
  const startMs = Date.parse(startsAt);
  const asOfMs = Date.parse(asOf);
  const missing = (reason) => ({
    available: false, name: null, observedAt: null, ageHours: null, reason
  });
  if (!Number.isFinite(startMs) || !Number.isFinite(asOfMs)) {
    return missing("A valid event time and forecast timestamp are required for QB evidence.");
  }
  const cutoff = Math.min(startMs, asOfMs);
  const rows = (depthCharts || []).filter((row) => {
    const timestamp = Date.parse(row.dt);
    const position = String(row.pos_abb || row.pos_name || row.position || "").toUpperCase();
    return normalizeTeam(row.team) === team && position === "QB" &&
      Number.isFinite(timestamp) && timestamp <= cutoff;
  }).sort((a, b) => Date.parse(b.dt) - Date.parse(a.dt));
  if (!rows.length) {
    return missing("No dated QB depth-chart evidence at or before the forecast/kickoff cutoff.");
  }
  const observedMs = Date.parse(rows[0].dt);
  const latestRows = rows.filter((row) => Date.parse(row.dt) === observedMs);
  const names = [...new Map(latestRows
    .filter((row) => number(row.pos_rank) === 1)
    .map((row) => String(row.player_name || row.full_name || "").trim())
    .filter(Boolean)
    .map((name) => [normalizePlayerName(name), name])).values()];
  const ageHours = (cutoff - observedMs) / (60 * 60 * 1000);
  const reason = ageHours > QB_DEPTH_CHART_MAX_AGE_HOURS
    ? `QB depth-chart evidence exceeds the ${QB_DEPTH_CHART_MAX_AGE_HOURS}-hour freshness limit.`
    : names.length !== 1
      ? "The latest depth chart does not identify one unambiguous QB1."
      : null;
  return {
    available: reason === null,
    name: names.length === 1 ? names[0] : null,
    observedAt: new Date(observedMs).toISOString(),
    ageHours,
    reason
  };
}

function qbAvailabilityContext({
  schedule,
  depthCharts,
  season,
  team,
  game,
  side,
  startsAt,
  asOf = new Date(Date.now()).toISOString(),
  historicalReplay = false
}) {
  const listed = side === "home"
    ? game?.home_qb_name || null
    : game?.away_qb_name || null;
  const depthEvidence = historicalReplay
    ? null
    : currentDepthChartQb(depthCharts, team, startsAt, asOf);
  const depthChart = historicalReplay
    ? latestDepthChartQb(depthCharts, team)
    : depthEvidence.name;
  const prior = latestPriorQb(schedule, season, team, game);
  const depthChartDisagreement = Boolean(
    listed &&
    depthChart &&
    normalizePlayerName(listed) !== normalizePlayerName(depthChart)
  );
  const reasons = historicalReplay ? [] : [
    !listed ? "The schedule does not identify a quarterback." : null,
    depthEvidence.reason,
    depthChartDisagreement
      ? `Schedule QB ${listed} conflicts with depth-chart QB1 ${depthChart}.`
      : null
  ].filter(Boolean);
  const resolved = historicalReplay ? Boolean(listed || depthChart) : reasons.length === 0;
  const expected = historicalReplay
    ? listed || depthChart || null
    : resolved ? listed : null;
  const changedFromPrior = Boolean(
    expected &&
    prior &&
    normalizePlayerName(expected) !== normalizePlayerName(prior)
  );

  let adjustmentPoints = 0;
  if (changedFromPrior) adjustmentPoints -= 0.4;
  if (depthChartDisagreement) adjustmentPoints -= 0.45;
  adjustmentPoints = clamp(adjustmentPoints, -0.85, 0);

  let confidence = 0.45;
  if (expected) confidence += 0.2;
  if (prior) confidence += 0.1;
  if (depthChart) confidence += 0.1;
  if (depthChartDisagreement) confidence -= 0.2;
  confidence = clamp(confidence, 0, 1);

  return {
    expected,
    scheduleListed: listed,
    depthChartQb1: depthChart,
    previousStarter: prior,
    changedFromPrior,
    depthChartDisagreement,
    adjustmentPoints,
    confidence,
    resolved,
    reasons,
    depthChartObservedAt: depthEvidence?.observedAt ?? null,
    depthChartAgeHours: depthEvidence?.ageHours ?? null,
    source: {
      schedule: Boolean(listed),
      depthChart: Boolean(depthChart),
      injuryReport: false,
      scheduleGameId: game?.game_id || null,
      scheduleSource: "nflverse_schedule",
      depthChartSource: "nflverse_daily_depth_charts"
    }
  };
}

function weatherTotalAdjustment({
  temperatureF,
  windMph,
  windGustMph,
  precipitationProbability
}) {
  let adjustment = 0;
  if (Number.isFinite(windMph) && windMph > 12) {
    adjustment -= Math.min(1.5, (windMph - 12) * 0.10);
  }
  if (Number.isFinite(windGustMph) && windGustMph > 25) {
    adjustment -= Math.min(0.6, (windGustMph - 25) * 0.03);
  }
  if (Number.isFinite(temperatureF) && temperatureF < 32) {
    adjustment -= Math.min(0.8, (32 - temperatureF) * 0.04);
  } else if (Number.isFinite(temperatureF) && temperatureF > 85) {
    adjustment += Math.min(0.3, (temperatureF - 85) * 0.015);
  }
  if (
    Number.isFinite(precipitationProbability) &&
    precipitationProbability >= 75
  ) {
    adjustment -= 0.45;
  } else if (
    Number.isFinite(precipitationProbability) &&
    precipitationProbability >= 50
  ) {
    adjustment -= 0.25;
  }
  return clamp(adjustment, -2.0, 0.5);
}

function nearestHourlyWeather(hourly, startsAt) {
  const target = Date.parse(startsAt || "");
  const times = hourly?.time || [];
  if (!Number.isFinite(target) || !times.length) return null;

  let bestIndex = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < times.length; i += 1) {
    // The request uses timezone=UTC, but Open-Meteo omits the ISO offset.
    // Parsing that string as local time shifts the forecast on non-UTC hosts.
    const time = String(times[i]);
    const timestamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(time)
      ? time
      : `${time}Z`);
    if (!Number.isFinite(timestamp)) continue;
    const distance = Math.abs(timestamp - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  if (bestIndex < 0 || bestDistance > 2 * 60 * 60 * 1000) return null;

  return {
    temperatureF: number(hourly.temperature_2m?.[bestIndex]),
    precipitationProbability: number(
      hourly.precipitation_probability?.[bestIndex]
    ),
    windMph: number(hourly.wind_speed_10m?.[bestIndex]),
    windGustMph: number(hourly.wind_gusts_10m?.[bestIndex]),
    weatherCode: number(hourly.weather_code?.[bestIndex]),
    forecastTime: times[bestIndex]
  };
}

async function loadWeatherContext({
  scheduled=false,
  event,
  schedule,
  season,
  homeTeam
}) {
  const awayTeam = normalizeTeam(
    event?.matchup?.away?.name || event?.matchup?.away?.short
  );
  const game = currentScheduleGame(
    schedule,
    event,
    season,
    awayTeam,
    homeTeam
  );
  const roof = String(game?.roof || "").toLowerCase();
  const controlled = ["dome", "closed"].includes(roof);
  if (controlled) {
    return {
      available: true,
      controlledEnvironment: true,
      source: "nflverse_roof",
      roof,
      totalAdjustmentPoints: 0,
      warning: null
    };
  }

  // Schedule temperatures do not include gusts or precipitation. Never use
  // the nominal home stadium for an unmatched or neutral-site matchup.
  if (!game || game.location==='Neutral') {
    return {available:false,controlledEnvironment:false,totalAdjustmentPoints:0,
      warning:'Outdoor venue not verified.'};
  }

  const minute=dueCheckpoint(event.startsAt,Date.now());
  if(!scheduled && minute && game.game_id){
    const startsAt=new Date(event.startsAt).toISOString();
    const id=[game.game_id,startsAt,minute].join('|');
    const snapshot=await nflWeatherStore()?.read(id).catch(()=>null);
    const age=Date.now()-Date.parse(snapshot?.checkedAt);
    if(snapshot?.complete && snapshot.startsAt===startsAt && snapshot.minute===minute &&
        snapshot.gameId===game.game_id && snapshot.weather?.window && age>=0 && age<5*60_000)
      return {...snapshot.weather,checkpoint:minute,checkedAt:snapshot.checkedAt};
  }

  const coordinates = STADIUM_COORDINATES[homeTeam];
  const startsAtMs = Date.parse(event?.startsAt || "");
  const daysAway = Number.isFinite(startsAtMs)
    ? (startsAtMs - Date.now()) / (24 * 60 * 60 * 1000)
    : null;
  if (
    !coordinates ||
    daysAway === null ||
    daysAway < -0.5 ||
    daysAway > 8
  ) {
    return {
      available: false,
      controlledEnvironment: false,
      source: null,
      roof: roof || null,
      totalAdjustmentPoints: 0,
      warning:
        "Outdoor forecast is unavailable for this venue/time window."
    };
  }

  const [latitude, longitude] = coordinates;
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: [
      "temperature_2m",
      "precipitation_probability",
      "precipitation",
      "wind_speed_10m",
      "wind_gusts_10m",
      "weather_code"
    ].join(","),
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timezone: "UTC",
    forecast_days: "9"
  });
  try {
    const forecast = await fetchJsonCached(
      `${OPEN_METEO_FORECAST_URL}?${params.toString()}`,
      scheduled ? 0 : daysAway <= 2/24 ? 60_000 : 15*60_000
    );
    const point = nearestHourlyWeather(forecast?.hourly, event?.startsAt);
    if (!point) {
      throw new Error("forecast hour not found");
    }
    return {
      available: true,
      controlledEnvironment: false,
      source: "open_meteo",
      roof: roof || null,
      ...point,
      window:gameWindow(forecast.hourly,event.startsAt),
      totalAdjustmentPoints: weatherTotalAdjustment(point),
      warning: null
    };
  } catch (error) {
    return {
      available: false,
      controlledEnvironment: false,
      source: "open_meteo",
      roof: roof || null,
      totalAdjustmentPoints: 0,
      warning:
        error instanceof Error ? error.message : String(error)
    };
  }
}

function legacyScheduleGame(schedule, event, season, away, home) {
  const startsAt = event?.startsAt ? new Date(event.startsAt) : null;
  const date = startsAt && !Number.isNaN(startsAt.valueOf())
    ? startsAt.toISOString().slice(0, 10)
    : null;

  return schedule.find((game) =>
    number(game.season) === season &&
    game.away_team === away &&
    game.home_team === home &&
    (!date || game.gameday === date)
  ) || schedule.find((game) =>
    number(game.season) === season &&
    game.away_team === away &&
    game.home_team === home
  ) || null;
}

function currentScheduleGame(schedule, event, season, away, home, historicalReplay = false) {
  if (historicalReplay) {
    return legacyScheduleGame(schedule, event, season, away, home);
  }
  const startMs = Date.parse(event?.startsAt);
  if (!Number.isFinite(startMs)) return null;
  // nflverse gameday is the Eastern source date, including games whose UTC
  // kickoff falls on the next day. Never fall back to another meeting.
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date(startMs)).map(({ type, value }) => [type, value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const matches = schedule.filter((game) =>
    number(game.season) === season &&
    game.away_team === away &&
    game.home_team === home &&
    game.gameday === date
  );
  return matches.length === 1 ? matches[0] : null;
}

function exactLineBest(market, line = null) {
  let bestOdds = null;
  let bestBook = null;
  let bookCount = 0;
  for (const [book, price] of Object.entries(market?.books || {})) {
    if (!price || price.available === false) continue;
    const odds = number(price.odds);
    if (odds === null) continue;
    if (line !== null) {
      const offeredLine = number(price.line);
      if (offeredLine === null || Math.abs(offeredLine - line) > 1e-9) {
        continue;
      }
    }
    bookCount += 1;
    if (bestOdds === null || odds > bestOdds) {
      bestOdds = odds;
      bestBook = book;
    }
  }
  return { odds: bestOdds, book: bestBook, bookCount };
}

function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const value = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1 / (1 + p * value);
  const y = 1 -
    (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) *
      t * Math.exp(-value * value);
  return sign * y;
}

function normalCdf(x, meanValue, standardDeviation) {
  return 0.5 * (
    1 + erf((x - meanValue) / (standardDeviation * Math.SQRT2))
  );
}

function hashSeed(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rngFromSeed(seed) {
  let state = seed || 1;
  return () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function standardNormal(rng) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function simulateGame({
  eventId,
  projectedHomeMargin,
  projectedTotal,
  homeSpread,
  totalLine,
  iterations = 20000
}) {
  const rng = rngFromSeed(hashSeed(eventId));
  let homeWin = 0;
  let awayWin = 0;
  let homeCover = 0;
  let awayCover = 0;
  let spreadPush = 0;
  let over = 0;
  let under = 0;
  let totalPush = 0;
  let homePointsSum = 0;
  let awayPointsSum = 0;

  for (let i = 0; i < iterations; i += 1) {
    const margin = projectedHomeMargin + 13.6 * standardNormal(rng);
    const total = Math.max(
      Math.abs(margin),
      projectedTotal + 13.8 * standardNormal(rng)
    );
    const homePoints = Math.max(0, (total + margin) / 2);
    const awayPoints = Math.max(0, (total - margin) / 2);
    homePointsSum += homePoints;
    awayPointsSum += awayPoints;

    if (margin > 0) homeWin += 1;
    else awayWin += 1;

    if (Number.isFinite(homeSpread)) {
      const adjusted = margin + homeSpread;
      if (adjusted > 1e-9) homeCover += 1;
      else if (adjusted < -1e-9) awayCover += 1;
      else spreadPush += 1;
    }

    if (Number.isFinite(totalLine)) {
      if (total > totalLine + 1e-9) over += 1;
      else if (total < totalLine - 1e-9) under += 1;
      else totalPush += 1;
    }
  }

  return {
    iterations,
    projectedScore: {
      away: Number((awayPointsSum / iterations).toFixed(1)),
      home: Number((homePointsSum / iterations).toFixed(1))
    },
    moneyline: {
      away: awayWin / iterations,
      home: homeWin / iterations
    },
    spread: {
      away: awayCover / iterations,
      home: homeCover / iterations,
      push: spreadPush / iterations
    },
    total: {
      over: over / iterations,
      under: under / iterations,
      push: totalPush / iterations
    }
  };
}


function calibratedProbabilityBlend(
  marketProbability,
  independentProbability,
  dynamicIndependentWeight,
  shrinkage
) {
  if (
    !Number.isFinite(marketProbability) ||
    !Number.isFinite(independentProbability)
  ) {
    return null;
  }
  const effectiveWeight = clamp(
    dynamicIndependentWeight * shrinkage,
    0,
    1
  );
  return clamp(
    marketProbability +
      effectiveWeight * (independentProbability - marketProbability),
    1e-6,
    1 - 1e-6
  );
}

function marketPairProbability(side, opponent) {
  return noVigProbability(
    side?.consensus?.odds,
    opponent?.consensus?.odds
  );
}

function candidate({
  eventId,
  marketType,
  side,
  label,
  market,
  opponentMarket,
  modelProbability,
  line = null,
  dataQuality
}) {
  const best = exactLineBest(market, line);
  const fairProbability = marketPairProbability(market, opponentMarket);
  const edge = fairProbability === null
    ? null
    : modelProbability - fairProbability;
  const ev = best.odds === null
    ? null
    : expectedValue(modelProbability, best.odds);
  const shadowPlay =
    dataQuality >= 0.68 &&
    best.bookCount >= 2 &&
    edge !== null &&
    edge >= 0.035 &&
    ev !== null &&
    ev >= 0.03;

  return {
    id: `${eventId}|${marketType}|${side}|${line ?? "na"}`,
    marketType,
    side,
    label,
    line,
    modelProbability,
    marketFairProbability: fairProbability,
    edgePctPoints: edge === null ? null : edge * 100,
    bestBook: best.book,
    bestOdds: best.odds,
    exactLineBookCount: best.bookCount,
    evPct: ev === null ? null : ev * 100,
    dataQuality,
    shadowStatus: shadowPlay ? "PLAY" : "PASS",
    status: "PASS",
    productionEligible: false,
    reason: shadowPlay
      ? "Shadow edge clears the NFL v1 threshold; production remains disabled pending backtest."
      : "NFL v1 production is disabled; shadow edge or data-quality threshold was not met."
  };
}

function dataQuality(
  home,
  away,
  game,
  boardEvent,
  availability = null,
  weather = null
) {
  const currentGames = Math.min(
    home.currentSeasonGames,
    away.currentSeasonGames
  );
  const statsGames = Math.min(home.statGames, away.statGames);
  const moneylineBooks = Math.min(
    exactLineBest(boardEvent?.markets?.moneyline?.home).bookCount,
    exactLineBest(boardEvent?.markets?.moneyline?.away).bookCount
  );
  let score = 0.38;
  score += Math.min(0.18, currentGames * 0.04);
  score += Math.min(0.16, statsGames * 0.02);
  score += Math.min(0.16, moneylineBooks * 0.04);
  if (game?.home_qb_name && game?.away_qb_name) score += 0.04;
  if (game?.away_rest && game?.home_rest) score += 0.03;
  if (
    availability?.home?.confidence >= 0.65 &&
    availability?.away?.confidence >= 0.65
  ) {
    score += 0.04;
  }
  if (weather?.available || weather?.controlledEnvironment) {
    score += 0.03;
  }
  return clamp(score, 0, 1);
}

function projectEvent({
  event,
  schedule,
  stats,
  depthCharts = [],
  snapshots,
  baseline,
  season,
  weatherContext = null,
  sourceHealth = null,
  injuryData = null,
  disableAvailabilityAdjustments = false,
  asOf = new Date(Date.now()).toISOString(),
  simulationIterations = 20000
}) {
  const away = normalizeTeam(
    event?.matchup?.away?.name || event?.matchup?.away?.short
  );
  const home = normalizeTeam(
    event?.matchup?.home?.name || event?.matchup?.home?.short
  );
  const matchup = {
    away: { ...event?.matchup?.away, nflverse: away },
    home: { ...event?.matchup?.home, nflverse: home }
  };
  const readinessBase = {
    scope: "quarterback_source_agreement",
    asOf,
    historicalReplay: disableAvailabilityAdjustments,
    maxDepthChartAgeHours: QB_DEPTH_CHART_MAX_AGE_HOURS
  };
  const unavailable = (reasons, gameContext = null) => ({
    eventID: event?.eventID ?? null,
    available: false,
    startsAt: event?.startsAt ?? null,
    matchup,
    reason: reasons.join(" "),
    forecastReadiness: { ...readinessBase, available: false, reasons },
    gameContext,
    markets: []
  });
  if (!away || !home) {
    return unavailable(["Unable to map one or both NFL teams to nflverse."]);
  }

  const awaySnapshot = snapshots.get(away);
  const homeSnapshot = snapshots.get(home);
  if (!awaySnapshot || !homeSnapshot) {
    return unavailable(["Historical NFL feature data is unavailable for one or both teams."]);
  }

  const game = currentScheduleGame(
    schedule, event, season, away, home, disableAvailabilityAdjustments
  );
  if (!game && !disableAvailabilityAdjustments) {
    return unavailable([
      "Cannot bind a unique NFL schedule game to the event's teams, season and America/New_York source date."
    ]);
  }
  const awayPower = teamPower(awaySnapshot, baseline);
  const homePower = teamPower(homeSnapshot, baseline);
  const neutral = String(game?.location || "").toLowerCase() === "neutral";
  const homeField = neutral ? 0 : 2.0;
  const restDiff = clamp(
    (number(game?.home_rest) ?? 7) - (number(game?.away_rest) ?? 7),
    -4,
    4
  );
  const restAdjustment = restDiff * 0.16;
  const availability = {
    away: qbAvailabilityContext({
      schedule,
      depthCharts,
      season,
      team: away,
      game,
      side: "away",
      startsAt: event.startsAt,
      asOf,
      historicalReplay: disableAvailabilityAdjustments
    }),
    home: qbAvailabilityContext({
      schedule,
      depthCharts,
      season,
      team: home,
      game,
      side: "home",
      startsAt: event.startsAt,
      asOf,
      historicalReplay: disableAvailabilityAdjustments
    })
  };
  const gameContext = {
    season,
    week: number(game?.week),
    neutralSite: neutral,
    awayRest: number(game?.away_rest),
    homeRest: number(game?.home_rest),
    awayQB: disableAvailabilityAdjustments ? game?.away_qb_name || null : availability.away.expected,
    homeQB: disableAvailabilityAdjustments ? game?.home_qb_name || null : availability.home.expected,
    roof: game?.roof || null,
    surface: game?.surface || null,
    stadium: game?.stadium || null,
    availability,
    injuries: nflInjuryEvidence({ data: injuryData, schedule, season, homeTeam: home, awayTeam: away, startsAt: event.startsAt, asOf }),
    weather: weatherContext,
    weatherRisk:weatherRisk(weatherContext),
    sourceHealth
  };
  const readinessReasons = Object.entries(availability).flatMap(([side, context]) =>
    context.reasons.map((reason) => `${side === "home" ? home : away}: ${reason}`)
  );
  // A starter ruled out invalidates the QB assumption. Never guess the backup.
  if (gameContext.injuries.sourceUpdatedAt) {
    for (const r of gameContext.injuries.reports) {
      const starter = r.team === home ? gameContext.homeQB : gameContext.awayQB;
      if (r.position === 'QB' && r.reportStatus === 'Out' &&
          normalizePlayerName(starter) === normalizePlayerName(r.playerName))
        readinessReasons.push(r.team + ': expected quarterback reported Out. Recheck starter.');
    }
  }
  if (!disableAvailabilityAdjustments && readinessReasons.length) {
    const held = unavailable(readinessReasons, gameContext);
    // Keep the starter-dependent projection blocked. Expose completed scores
    // separately for the research page only when disagreement is the sole hold.
    if (readinessReasons.every(reason => reason.includes(" conflicts with depth-chart QB1 "))) {
      const cutoff = [game.gameday, new Date(asOf).toISOString().slice(0,10)].sort()[0];
      const prior = team => teamGameHistory(schedule, season, team, cutoff)
        .filter(g => g.gameId && g.season === season && g.week < number(game.week) &&
          [g.pointsFor,g.pointsAgainst].every(n => Number.isInteger(n) && n >= 0 && n < 100));
      const h = prior(home), a = prior(away);
      const common = new Set(h.filter(g => a.some(x => x.gameId === g.gameId)).map(g => g.gameId));
      const scores = rows => rows.filter(g => !common.has(g.gameId)).map(g => [g.pointsFor,g.pointsAgainst]);
      if ([h,a].every(rows => new Set(rows.map(g => g.gameId)).size === rows.length))
        held.recentResults = {home:scores(h),away:scores(a),productionEligible:false};
    }
    return held;
  }
  const forecastReadiness = { ...readinessBase, available: true, reasons: [] };
  const qbAdjustment = disableAvailabilityAdjustments
    ? 0
    : (
        availability.home.adjustmentPoints -
        availability.away.adjustmentPoints
      );

  const impact = injuryImpact(gameContext.injuries, home, away, disableAvailabilityAdjustments);
  gameContext.injuryImpact = impact;
  const independentHomeMargin =
    homeField +
    2.55 * (homePower.composite - awayPower.composite) +
    restAdjustment +
    qbAdjustment + impact.homeMargin;

  const leaguePoints = baseline.pointsFor.mean || 22.5;
  const homeExpected =
    leaguePoints +
    0.48 * ((homeSnapshot.pointsFor ?? leaguePoints) - leaguePoints) +
    0.42 * ((awaySnapshot.pointsAgainst ?? leaguePoints) - leaguePoints) +
    1.2 * homePower.components.offenseEpa -
    0.9 * awayPower.components.defenseEpa;
  const awayExpected =
    leaguePoints +
    0.48 * ((awaySnapshot.pointsFor ?? leaguePoints) - leaguePoints) +
    0.42 * ((homeSnapshot.pointsAgainst ?? leaguePoints) - leaguePoints) +
    1.2 * awayPower.components.offenseEpa -
    0.9 * homePower.components.defenseEpa;
  const baseIndependentTotal = clamp(homeExpected + awayExpected, 30, 62);
  const weatherAdjustment = Number(
    weatherContext?.totalAdjustmentPoints || 0
  );
  const independentTotal = clamp(
    baseIndependentTotal + weatherAdjustment + impact.total,
    30,
    62
  );

  const homeSpreadMarket = event?.markets?.spread?.home;
  const totalOverMarket = event?.markets?.total?.over;
  const marketHomeSpread = number(homeSpreadMarket?.consensus?.line);
  const marketTotal = number(totalOverMarket?.consensus?.line);
  const marketHomeMargin = marketHomeSpread === null
    ? null
    : -marketHomeSpread;

  const maturityGames = Math.min(
    homeSnapshot.currentSeasonGames,
    awaySnapshot.currentSeasonGames
  );
  const independentWeight = clamp(0.25 + 0.03 * maturityGames, 0.25, 0.50);
  const marketWeight = 1 - independentWeight;

  const projectedHomeMargin = marketHomeMargin === null
    ? independentHomeMargin
    : marketWeight * marketHomeMargin +
      independentWeight * independentHomeMargin;
  const projectedTotal = marketTotal === null
    ? independentTotal
    : marketWeight * marketTotal +
      independentWeight * independentTotal;

  const simulation = simulateGame({
    eventId: event.eventID,
    projectedHomeMargin,
    projectedTotal,
    homeSpread: marketHomeSpread,
    totalLine: marketTotal,
    iterations: simulationIterations
  });

  const quality = dataQuality(
    homeSnapshot,
    awaySnapshot,
    game,
    event,
    availability,
    weatherContext
  );

  const markets = [];
  const homeMl = event?.markets?.moneyline?.home;
  const awayMl = event?.markets?.moneyline?.away;
  if (homeMl && awayMl) {
    const marketHomeMl = marketPairProbability(homeMl, awayMl);
    const marketAwayMl = marketPairProbability(awayMl, homeMl);
    const independentHomeMl = 1 - normalCdf(
      0,
      independentHomeMargin,
      13.6
    );
    const independentAwayMl = 1 - independentHomeMl;
    const calibratedHomeMl = calibratedProbabilityBlend(
      marketHomeMl,
      independentHomeMl,
      independentWeight,
      NFL_MARKET_SHRINKAGE.moneyline
    );
    const calibratedAwayMl = calibratedProbabilityBlend(
      marketAwayMl,
      independentAwayMl,
      independentWeight,
      NFL_MARKET_SHRINKAGE.moneyline
    );
    markets.push(candidate({
      eventId: event.eventID,
      marketType: "moneyline",
      side: "home",
      label: event.matchup.home.name,
      market: homeMl,
      opponentMarket: awayMl,
      modelProbability: calibratedHomeMl,
      dataQuality: quality
    }));
    markets.push(candidate({
      eventId: event.eventID,
      marketType: "moneyline",
      side: "away",
      label: event.matchup.away.name,
      market: awayMl,
      opponentMarket: homeMl,
      modelProbability: calibratedAwayMl,
      dataQuality: quality
    }));
  }

  const homeSpread = event?.markets?.spread?.home;
  const awaySpread = event?.markets?.spread?.away;
  if (
    homeSpread &&
    awaySpread &&
    marketHomeSpread !== null
  ) {
    const marketHomeCover = marketPairProbability(
      homeSpread,
      awaySpread
    );
    const marketAwayCover = marketPairProbability(
      awaySpread,
      homeSpread
    );
    const independentHomeCover = 1 - normalCdf(
      -marketHomeSpread,
      independentHomeMargin,
      13.6
    );
    const independentAwayCover = 1 - independentHomeCover;
    const calibratedHomeCover = calibratedProbabilityBlend(
      marketHomeCover,
      independentHomeCover,
      independentWeight,
      NFL_MARKET_SHRINKAGE.spread
    );
    const calibratedAwayCover = calibratedProbabilityBlend(
      marketAwayCover,
      independentAwayCover,
      independentWeight,
      NFL_MARKET_SHRINKAGE.spread
    );
    markets.push(candidate({
      eventId: event.eventID,
      marketType: "spread",
      side: "home",
      label: event.matchup.home.name,
      market: homeSpread,
      opponentMarket: awaySpread,
      modelProbability: calibratedHomeCover,
      line: marketHomeSpread,
      dataQuality: quality
    }));
    markets.push(candidate({
      eventId: event.eventID,
      marketType: "spread",
      side: "away",
      label: event.matchup.away.name,
      market: awaySpread,
      opponentMarket: homeSpread,
      modelProbability: calibratedAwayCover,
      line: -marketHomeSpread,
      dataQuality: quality
    }));
  }

  const overMarket = event?.markets?.total?.over;
  const underMarket = event?.markets?.total?.under;
  if (overMarket && underMarket && marketTotal !== null) {
    const marketOver = marketPairProbability(overMarket, underMarket);
    const marketUnder = marketPairProbability(underMarket, overMarket);
    const independentOver = 1 - normalCdf(
      marketTotal,
      independentTotal,
      13.8
    );
    const independentUnder = 1 - independentOver;
    const calibratedOver = calibratedProbabilityBlend(
      marketOver,
      independentOver,
      independentWeight,
      NFL_MARKET_SHRINKAGE.total
    );
    const calibratedUnder = calibratedProbabilityBlend(
      marketUnder,
      independentUnder,
      independentWeight,
      NFL_MARKET_SHRINKAGE.total
    );
    markets.push(candidate({
      eventId: event.eventID,
      marketType: "total",
      side: "over",
      label: "Over",
      market: overMarket,
      opponentMarket: underMarket,
      modelProbability: calibratedOver,
      line: marketTotal,
      dataQuality: quality
    }));
    markets.push(candidate({
      eventId: event.eventID,
      marketType: "total",
      side: "under",
      label: "Under",
      market: underMarket,
      opponentMarket: overMarket,
      modelProbability: calibratedUnder,
      line: marketTotal,
      dataQuality: quality
    }));
  }

  return {
    eventID: event.eventID,
    available: true,
    startsAt: event.startsAt,
    matchup,
    forecastReadiness,
    gameContext,
    model: {
      version: "NFL Team Markets v3-shadow",
      productionEligible: false,
      independentWeight,
      marketWeight,
      calibration: {
        version: NFL_CALIBRATION_VERSION,
        validationSeason: 2024,
        untouchedTestSeason: 2025,
        shrinkage: NFL_MARKET_SHRINKAGE,
        productionEligible: false
      },
      projectedHomeMargin: Number(projectedHomeMargin.toFixed(3)),
      projectedTotal: Number(projectedTotal.toFixed(3)),
      independentHomeMargin: Number(independentHomeMargin.toFixed(3)),
      independentTotal: Number(independentTotal.toFixed(3)),
      baseIndependentTotal: Number(baseIndependentTotal.toFixed(3)),
      qbAdjustmentPoints: Number(qbAdjustment.toFixed(3)),
      weatherAdjustmentPoints: Number(weatherAdjustment.toFixed(3)),
      availabilityAdjustmentApplied: !disableAvailabilityAdjustments,
      simulationIterations,
      dataQuality: Number(quality.toFixed(3))
    },
    simulation,
    teamFeatures: {
      away: {
        ...awaySnapshot,
        power: awayPower
      },
      home: {
        ...homeSnapshot,
        power: homePower
      }
    },
    markets: markets.map((market) => {
      const independentContributionWeight = independentWeight * NFL_MARKET_SHRINKAGE[market.marketType];
      return {
        ...market,
        probabilitySource: independentContributionWeight > 0 ? "market_blend" : "market_only",
        independentContributionWeight,
        calibrationVersion: NFL_CALIBRATION_VERSION
      };
    }).sort((a, b) =>
      (b.evPct ?? -999) - (a.evPct ?? -999)
    )
  };
}

export async function loadNflSchedule(){
  return parseCsv(await fetchTextCached(NFLVERSE_GAMES_URL,5*60_000));
}

// Reuse only the parsed subset of the same cached source, never extend its TTL.
const qbCache = new WeakMap();
function quarterbackRows(season, text) {
  const entry = cacheState().get(NFLVERSE_DEPTH_CHART_URL(season));
  if (entry?.text !== text) return parseCsv(text, true);
  if (!qbCache.has(entry)) qbCache.set(entry, parseCsv(text, true));
  return qbCache.get(entry);
}

async function loadNflData(season, {quarterbacksOnly = false} = {}) {
  const [gamesText, currentStatsText, previousStatsText, depthResult, injuryData] =
    await Promise.all([
      fetchTextCached(NFLVERSE_GAMES_URL),
      fetchTextCached(NFLVERSE_STATS_URL(season)),
      fetchTextCached(NFLVERSE_STATS_URL(season - 1)),
      fetchTextCached(NFLVERSE_DEPTH_CHART_URL(season), 60 * 60 * 1000)
        .then((text) => ({ ok: true, text }))
        .catch((error) => ({
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        })),
      loadNflInjuryData(season)
    ]);
  return {
    schedule: parseCsv(gamesText),
    stats: [
      ...parseCsv(previousStatsText),
      ...parseCsv(currentStatsText)
    ],
    depthCharts: depthResult.ok ? (quarterbacksOnly ? quarterbackRows(season, depthResult.text) : parseCsv(depthResult.text)) : [],
    injuryData,
    sourceHealth: {
      schedule: { status: "HEALTHY", source: "nflverse" },
      teamStats: { status: "HEALTHY", source: "nflverse" },
      depthCharts: {
        status: depthResult.ok ? "HEALTHY" : "UNAVAILABLE",
        source: "nflverse",
        error: depthResult.ok ? null : depthResult.error
      },
      injuries: nflInjurySourceHealth(injuryData)
    }
  };
}

export {
  STADIUM_COORDINATES,
  NFLVERSE_GAMES_URL,
  NFLVERSE_STATS_URL,
  NFLVERSE_DEPTH_CHART_URL,
  OPEN_METEO_FORECAST_URL,
  NFL_MARKET_SHRINKAGE,
  normalizeTeam,
  parseCsv,
  seasonForDate,
  loadNflData,
  loadWeatherContext,
  qbAvailabilityContext,
  weatherTotalAdjustment,
  projectEvent,
  teamSnapshot,
  leagueBaselines,
  simulateGame
};
