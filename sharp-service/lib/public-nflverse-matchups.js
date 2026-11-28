import { gunzipSync } from 'node:zlib';
import { TEAM_REGISTRY } from '../team-registry.js';

export const NFLVERSE_GAMES_URL = 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv';
export const nflversePlayerStatsUrl = season => `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv.gz`;
const METRICS = Object.freeze({
  passingYards: 'passing_yards', passingTouchdowns: 'passing_tds', interceptions: 'passing_interceptions',
  rushingAttempts: 'carries', rushingYards: 'rushing_yards', rushingTouchdowns: 'rushing_tds',
  receptions: 'receptions', receivingYards: 'receiving_yards', receivingTouchdowns: 'receiving_tds', targets: 'targets'
});
const POSITIONS = Object.freeze({
  QB: ['passingYards', 'passingTouchdowns', 'interceptions', 'rushingAttempts', 'rushingYards', 'rushingTouchdowns'],
  RB: ['rushingAttempts', 'rushingYards', 'rushingTouchdowns', 'receptions', 'receivingYards', 'receivingTouchdowns', 'targets'],
  WR: ['receptions', 'receivingYards', 'receivingTouchdowns', 'targets'],
  TE: ['receptions', 'receivingYards', 'receivingTouchdowns', 'targets']
});
const KNOWN_POSITIONS = new Set(['QB', 'RB', 'WR', 'TE', 'FB', 'K', 'P', 'LS', 'C', 'G', 'T', 'OT', 'OG', 'OL', 'DL', 'DE', 'DT', 'NT', 'LB', 'ILB', 'OLB', 'MLB', 'DB', 'CB', 'FS', 'SS', 'S', 'SAF']);
const SOURCE_NAME = 'nflverse weekly player stats + schedule';
const EASTERN = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const PLAYER_HEADERS = ['player_id', 'position', 'season', 'week', 'season_type', 'team', 'opponent_team', 'game_id', ...Object.values(METRICS)];
const SCHEDULE_HEADERS = ['game_id', 'season', 'game_type', 'week', 'gameday', 'gametime', 'away_team', 'home_team', 'away_score', 'home_score', 'result'];
const integer = value => typeof value === 'string' && /^-?\d+(?:\.0+)?$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
const currentSeason = now => { const date = new Date(now); return date.getUTCFullYear() - (date.getUTCMonth() < 2 ? 1 : 0); };
function easternDay(now) {
  const parts = Object.fromEntries(EASTERN.formatToParts(new Date(now)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function source(season, rows = [], extra = {}) {
  return { rows, source: { name: SOURCE_NAME, url: nflversePlayerStatsUrl(season), supportingUrl: NFLVERSE_GAMES_URL, status: rows.length ? 'AVAILABLE' : 'UNAVAILABLE', rowCount: rows.length, season: String(season), cutoff: null, ...extra } };
}

// Strict CSV parsing preserves quoted fields and rejects missing/extra cells,
// duplicate headers and unterminated quotes instead of silently filling zeros.
function csvRows(csv, required, maxBytes) {
  if (typeof csv !== 'string' || Buffer.byteLength(csv) > maxBytes) throw Error('NFLVERSE_CSV_SIZE_INVALID');
  const rows = [];
  let headers = null, row = [], cell = '', quoted = false, closed = false;
  function finishRow() {
    row.push(cell.replace(/\r$/, '')); cell = ''; closed = false;
    if (row.length === 1 && row[0] === '') { row = []; return; }
    if (!headers) {
      headers = row;
      if (new Set(headers).size !== headers.length || headers.some(header => !/^[a-z0-9_]+$/.test(header)) || required.some(header => !headers.includes(header))) throw Error('NFLVERSE_CSV_HEADERS_INVALID');
    } else {
      if (row.length !== headers.length || rows.length >= 50000) throw Error('NFLVERSE_CSV_ROW_INVALID');
      rows.push(Object.fromEntries(headers.map((header, index) => [header, row[index]])));
    }
    row = [];
  }
  for (let index = 0; index < csv.length; index++) {
    const char = csv[index];
    if (quoted) {
      if (char === '"' && csv[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') { quoted = false; closed = true; }
      else cell += char;
    } else if (char === '"') {
      if (cell || closed) throw Error('NFLVERSE_CSV_QUOTE_INVALID');
      quoted = true;
    } else if (char === ',') { row.push(cell); cell = ''; closed = false; }
    else if (char === '\n') finishRow();
    else if (closed && char !== '\r') throw Error('NFLVERSE_CSV_QUOTE_INVALID');
    else cell += char;
  }
  if (quoted) throw Error('NFLVERSE_CSV_QUOTE_INVALID');
  if (cell || row.length || closed) finishRow();
  if (!headers) throw Error('NFLVERSE_CSV_HEADERS_INVALID');
  return rows;
}

function teamFor(code) {
  const abbreviation = ({ LA: 'LAR', WAS: 'WSH', JAC: 'JAX' })[code] || code;
  const matches = TEAM_REGISTRY.filter(team => team.sport === 'NFL' && team.abbreviation === abbreviation);
  if (matches.length !== 1) return null;
  const team = matches[0];
  return { teamId: `${team.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_NFL`, teamName: team.name, teamAbbreviation: team.abbreviation };
}

export function parseNflversePositionStats(playerCsv, scheduleCsv, { season, now = Date.now() } = {}) {
  try {
    if (!Number.isInteger(season) || season < 2000 || season > 2100 || !Number.isFinite(now)) throw Error('NFLVERSE_SEASON_INVALID');
    const players = csvRows(playerCsv, PLAYER_HEADERS, 12 * 1024 * 1024);
    const schedule = csvRows(scheduleCsv, SCHEDULE_HEADERS, 5 * 1024 * 1024);
    const today = easternDay(now), knownGames = new Map(), games = new Map(), badGames = new Set();
    for (const game of schedule) {
      if (integer(game.season) !== season || game.game_type !== 'REG') continue;
      const week = integer(game.week);
      if (week === null || week < 1 || week > 18 || !teamFor(game.away_team) || !teamFor(game.home_team) || game.away_team === game.home_team || game.game_id !== `${season}_${String(week).padStart(2, '0')}_${game.away_team}_${game.home_team}`) throw Error('NFLVERSE_SCHEDULE_IDENTITY_INVALID');
      if (knownGames.has(game.game_id)) badGames.add(game.game_id);
      knownGames.set(game.game_id, game);
      const awayScore = integer(game.away_score), homeScore = integer(game.home_score), result = integer(game.result);
      // Future flex/TBD times are irrelevant to a past completed-game sample.
      if (awayScore === null || homeScore === null) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(game.gameday) || !Number.isFinite(Date.parse(game.gameday)) || new Date(game.gameday).toISOString().slice(0, 10) !== game.gameday) throw Error('NFLVERSE_SCHEDULE_DATE_INVALID');
      if (game.gameday >= today) continue;
      if (game.gameday < `${season}-08-01` || game.gameday >= `${season + 1}-02-01` || !/^([01]\d|2[0-3]):[0-5]\d$/.test(game.gametime)) throw Error('NFLVERSE_SCHEDULE_DATE_INVALID');
      if (awayScore < 0 || awayScore > 99 || homeScore < 0 || homeScore > 99 || result !== homeScore - awayScore) throw Error('NFLVERSE_FINAL_SCORE_INVALID');
      games.set(game.game_id, { ...game, week });
    }
    if (!games.size) throw Error('NFLVERSE_NO_PRIOR_COMPLETED_GAMES');
    const byDefense = new Map(), groups = new Map(), sides = new Map(), seenPlayers = new Set();
    let ignoredUnassignedZeroRows = 0;
    for (const game of games.values()) for (const defense of [game.away_team, game.home_team]) {
      if (!byDefense.has(defense)) byDefense.set(defense, []);
      byDefense.get(defense).push(game.game_id);
    }
    for (const player of players) {
      if (integer(player.season) !== season || player.season_type !== 'REG') continue;
      const known = knownGames.get(player.game_id);
      if (!known) throw Error('NFLVERSE_UNMAPPED_GAME_ID');
      const game = games.get(player.game_id);
      if (!game) continue; // Upcoming/current-Eastern-day and unfinalized games.
      const opponent = player.team === game.away_team ? game.home_team : player.team === game.home_team ? game.away_team : null;
      const playerKey = `${player.game_id}|${player.player_id}`;
      if (!opponent || player.opponent_team !== opponent || integer(player.week) !== game.week) { badGames.add(game.game_id); continue; }
      const rawValues = Object.fromEntries(Object.entries(METRICS).map(([metric, field]) => [metric, integer(player[field])]));
      // The published file contains anonymous, unpositioned administrative rows
      // whose offensive fields are all explicit zeros. They add no production
      // and cannot satisfy player, team-side or position coverage. A blank or
      // nonzero offensive value still invalidates the game; nothing is imputed.
      if (!player.player_id && !player.position && Object.values(rawValues).every(value => value === 0)) { ignoredUnassignedZeroRows++; continue; }
      if (!player.player_id || seenPlayers.has(playerKey)) { badGames.add(game.game_id); continue; }
      seenPlayers.add(playerKey);
      if (!sides.has(game.game_id)) sides.set(game.game_id, new Set());
      sides.get(game.game_id).add(player.team);
      if (!KNOWN_POSITIONS.has(player.position) && Object.values(rawValues).some(value => value !== 0)) { badGames.add(game.game_id); continue; }
      if (!POSITIONS[player.position]) continue; // Literal source position; no FB-to-RB remapping.
      const key = `${game.game_id}|${opponent}|${player.position}`;
      if (!groups.has(key)) groups.set(key, { totals: {}, missing: new Set() });
      const group = groups.get(key);
      for (const metric of POSITIONS[player.position]) {
        const value = rawValues[metric], yards = /Yards$/.test(metric);
        if (value === null || !yards && value < 0) group.missing.add(metric);
        else group.totals[metric] = (group.totals[metric] ?? 0) + value;
      }
    }
    for (const game of games.values()) if (sides.get(game.game_id)?.size !== 2) badGames.add(game.game_id);
    const cutoff = [...games.values()].map(game => game.gameday).sort().at(-1);
    const throughWeek = Math.max(...[...games.values()].map(game => game.week));
    const rows = [];
    let missingGroups = 0;
    for (const [defense, gameIds] of byDefense) for (const [position, metrics] of Object.entries(POSITIONS)) for (const metric of metrics) {
      let total = 0, complete = true;
      for (const gameId of gameIds) {
        const group = groups.get(`${gameId}|${defense}|${position}`);
        if (badGames.has(gameId) || !group || group.missing.has(metric) || !Number.isFinite(group.totals[metric])) { complete = false; break; }
        total += group.totals[metric];
      }
      if (!complete) { missingGroups++; continue; }
      rows.push({ ...teamFor(defense), sport: 'NFL', classification: 'POSITION_ALLOWED', position, metric, value: total / gameIds.length, total,
        unit: 'per_game', unitLabel: 'allowed per game to the whole position group', season: String(season), windowLabel: `${season} regular season, prior Eastern dates`,
        cutoff, cutoffLabel: `Completed games through ${cutoff} (Week ${throughWeek}); prior Eastern dates only`, sampleSize: gameIds.length, sampleUnit: 'verified completed team games',
        rank: null, rankOutOf: null, rankDirection: null, leagueAverage: null, sourceName: SOURCE_NAME, sourceUrl: nflversePlayerStatsUrl(season), supportingSourceUrl: NFLVERSE_GAMES_URL,
        method: 'Sum of weekly player raw stats at the literal listed QB/RB/WR/TE position, grouped by opponent and exact completed game; divided by all eligible completed games for that defense. Every game, position and metric must be represented. Fullbacks are not reclassified as running backs.',
        limitations: ['Source-listed position groups; no fullback or hybrid-position remapping', 'Position allowance is not an individual projection or a pace/opponent adjustment']
      });
    }
    return source(season, rows, { cutoff, throughWeek, eligibleGames: games.size, invalidOrMissingGames: badGames.size, ignoredUnassignedZeroRows, missingMetricGroups: missingGroups,
      ...(rows.length ? {} : { reason: 'NFLVERSE_POSITION_COVERAGE_INCOMPLETE' }), note: 'Raw weekly statistics reconciled to completed regular-season schedule games on earlier Eastern dates; incomplete groups are withheld instead of treated as zero.' });
  } catch (error) {
    return source(season, [], { reason: /^NFLVERSE_[A-Z_]+$/.test(error?.message || '') ? error.message : 'NFLVERSE_PARSE_FAILED' });
  }
}

async function boundedDownload(url, fetchImpl, { maxBytes, timeoutMs, releaseAsset = false }) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let target = url;
    for (let hop = 0; hop < 2; hop++) {
      const response = await fetchImpl(target, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { Accept: 'application/octet-stream,text/csv,text/plain' } });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers?.get?.('location');
        if (!releaseAsset || hop !== 0 || !location) throw Error('NFLVERSE_REDIRECT_NOT_ALLOWED');
        const next = new URL(location);
        if (next.protocol !== 'https:' || next.hostname !== 'release-assets.githubusercontent.com' || next.username || next.password || next.port || !next.pathname.startsWith('/github-production-release-asset/')) throw Error('NFLVERSE_REDIRECT_NOT_ALLOWED');
        await response.body?.cancel?.();
        target = next.href;
        continue;
      }
      if (!response.ok) throw Error(`NFLVERSE_HTTP_${response.status}`);
      if (response.url && response.url !== target) throw Error('NFLVERSE_REDIRECT_NOT_ALLOWED');
      const length = Number(response.headers?.get?.('content-length'));
      if (Number.isFinite(length) && length > maxBytes) throw Error('NFLVERSE_PAYLOAD_TOO_LARGE');
      if (!response.body?.getReader) throw Error('NFLVERSE_STREAM_UNAVAILABLE');
      const reader = response.body.getReader(), chunks = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maxBytes) throw Error('NFLVERSE_PAYLOAD_TOO_LARGE');
          chunks.push(value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      return Buffer.concat(chunks, size);
    }
    throw Error('NFLVERSE_REDIRECT_NOT_ALLOWED');
  } catch (error) {
    if (controller.signal.aborted) throw Error('NFLVERSE_TIMEOUT');
    throw Error(/^NFLVERSE_[A-Z_]+(?:_\d{3})?$/.test(error?.message || '') ? error.message : 'NFLVERSE_FETCH_FAILED');
  } finally { clearTimeout(timer); }
}

export async function collectNflversePositionStats({ fetchImpl = (...args) => fetch(...args), now = () => Date.now(), timeoutMs = 8000 } = {}) {
  const time = typeof now === 'function' ? now() : now, season = currentSeason(time);
  try {
    // Exactly two public bulk downloads. GitHub's ordinary release redirect is
    // accepted only to its release-asset host; no arbitrary URL or proxy input.
    const [compressed, schedule] = await Promise.all([
      boundedDownload(nflversePlayerStatsUrl(season), fetchImpl, { maxBytes: 2 * 1024 * 1024, timeoutMs, releaseAsset: true }),
      boundedDownload(NFLVERSE_GAMES_URL, fetchImpl, { maxBytes: 5 * 1024 * 1024, timeoutMs })
    ]);
    if (compressed[0] !== 0x1f || compressed[1] !== 0x8b) throw Error('NFLVERSE_GZIP_INVALID');
    let expanded;
    try { expanded = gunzipSync(compressed, { maxOutputLength: 12 * 1024 * 1024 }); }
    catch (error) { throw Error(error?.code === 'ERR_BUFFER_TOO_LARGE' ? 'NFLVERSE_EXPANDED_PAYLOAD_TOO_LARGE' : 'NFLVERSE_GZIP_INVALID'); }
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return parseNflversePositionStats(decoder.decode(expanded), decoder.decode(schedule), { season, now: typeof now === 'function' ? now() : now });
  } catch (error) {
    return source(season, [], { reason: /^NFLVERSE_[A-Z_]+(?:_\d{3})?$/.test(error?.message || '') ? error.message : 'NFLVERSE_FETCH_FAILED' });
  }
}
