// Current nflverse injury reports are evidence only. A practice designation is
// not a final inactive list, and an absent row is never evidence of good health.
import { CBS_NFL_INJURIES_URL, loadCbsNflInjuries, cbsNflSourceHealth, reconcileCbsNflInjuries } from './cbs-nfl-injuries.js';

export const nflverseInjuriesUrl = season =>
  `https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_${season}.csv`;

const CONTRACT = 'nflverse-injury-evidence-v1';
const MAX_BYTES = 2 * 1024 * 1024;
const CACHE_MS = 15 * 60 * 1000;
const MAX_RECEIPT_AGE_MS = 30 * 60 * 1000;
const MAX_SOURCE_AGE_MS = 48 * 60 * 60 * 1000;
const TEAMS = new Set('ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LV LAC LA MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS'.split(' '));
const HEADERS = ['season', 'game_type', 'team', 'week', 'gsis_id', 'position', 'full_name', 'report_primary_injury', 'report_secondary_injury', 'report_status', 'practice_primary_injury', 'practice_secondary_injury', 'practice_status'];
const REPORT_STATUSES = new Set(['', 'Out', 'Doubtful', 'Questionable']);
const PRACTICE_STATUSES = new Set(['', 'Did Not Participate In Practice', 'Limited Participation in Practice', 'Full Participation in Practice']);
const instant = value => typeof value === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
const teamCode = value => {
  const code = ({ LAR: 'LA', JAC: 'JAX', WSH: 'WAS' })[value] || value;
  return TEAMS.has(code) ? code : null;
};
const validSeason = value => Number.isInteger(value) && value >= 2000 && value <= 2100;

function base(season) {
  return { contract: CONTRACT, source: 'nflverse_injuries', sourceUrl: validSeason(season) ? nflverseInjuriesUrl(season) : null,
    season, status: 'UNAVAILABLE', fetchedAt: null, sourceUpdatedAt: null, publicationTimeKnown: false,
    rows: [], latestWeek: null, rowCount: 0, teamCount: 0, evidenceOnly: true,
    participationConfirmed: false, finalInactivesVerified: false, adjustmentApplied: false, productionEligible: false };
}

// Reject a changed/truncated schema, malformed quotes and ambiguous rows. The
// upstream CSV has no per-row publication timestamp, so none is invented here.
export function parseNflInjuryCsv(csv, { season, fetchedAt, sourceUpdatedAt = null } = {}) {
  const result = base(season);
  try {
    if (!validSeason(season) || !Number.isFinite(instant(fetchedAt))) throw Error('INJURY_RECEIPT_INVALID');
    if (sourceUpdatedAt !== null && (!Number.isFinite(instant(sourceUpdatedAt)) || instant(sourceUpdatedAt) > instant(fetchedAt))) throw Error('INJURY_SOURCE_TIMESTAMP_INVALID');
    if (typeof csv !== 'string' || Buffer.byteLength(csv) > MAX_BYTES) throw Error('INJURY_CSV_SIZE_INVALID');
    const records = [];
    let headers = null, row = [], cell = '', quoted = false, closed = false;
    const finish = () => {
      row.push(cell.replace(/\r$/, '')); cell = ''; closed = false;
      if (row.length === 1 && row[0] === '') { row = []; return; }
      if (!headers) {
        headers = row;
        if (new Set(headers).size !== headers.length || headers.some(h => !/^[a-z0-9_]+$/.test(h)) || HEADERS.some(h => !headers.includes(h))) throw Error('INJURY_CSV_HEADERS_INVALID');
      } else {
        if (row.length !== headers.length || records.length >= 25000) throw Error('INJURY_CSV_ROW_INVALID');
        records.push(Object.fromEntries(headers.map((h, i) => [h, row[i]])));
      }
      row = [];
    };
    for (let i = 0; i < csv.length; i++) {
      const c = csv[i];
      if (quoted) {
        if (c === '"' && csv[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') { quoted = false; closed = true; }
        else cell += c;
      } else if (c === '"') {
        if (cell || closed) throw Error('INJURY_CSV_QUOTE_INVALID');
        quoted = true;
      } else if (c === ',') { row.push(cell); cell = ''; closed = false; }
      else if (c === '\n') finish();
      else if (closed && c !== '\r') throw Error('INJURY_CSV_QUOTE_INVALID');
      else cell += c;
    }
    if (quoted) throw Error('INJURY_CSV_QUOTE_INVALID');
    if (cell || row.length || closed) finish();
    if (!headers) throw Error('INJURY_CSV_HEADERS_INVALID');
    const unique = new Map();
    for (const r of records) {
      const team = teamCode(r.team), week = Number(r.week);
      if (String(season) !== r.season || !['REG', 'POST'].includes(r.game_type) ||
          (r.season_type && r.season_type !== r.game_type) || !/^\d{1,2}$/.test(r.week) || week < 1 || week > 22 ||
          (r.game_type === 'REG' && week > 18) || (r.game_type === 'POST' && week < 19) ||
          !team || !/^00-\d{7}$/.test(r.gsis_id) || !/^[A-Z][A-Z/-]{0,9}$/.test(r.position) ||
          !r.full_name.trim() || r.full_name.length > 120 || Object.values(r).some(v => v.length > 500)) throw Error('INJURY_ROW_IDENTITY_INVALID');
      if (!REPORT_STATUSES.has(r.report_status) || !PRACTICE_STATUSES.has(r.practice_status)) throw Error('INJURY_DESIGNATION_INVALID');
      const normalized = { season, seasonType: r.game_type, week, team, playerId: r.gsis_id,
        playerName: r.full_name.trim(), position: r.position, reportStatus: r.report_status || null,
        reportPrimaryInjury: r.report_primary_injury || null, reportSecondaryInjury: r.report_secondary_injury || null,
        practiceStatus: r.practice_status || null, practicePrimaryInjury: r.practice_primary_injury || null,
        practiceSecondaryInjury: r.practice_secondary_injury || null, publishedAt: null };
      const key = JSON.stringify([season, r.game_type, week, team, r.gsis_id]);
      if (unique.has(key) && JSON.stringify(unique.get(key)) !== JSON.stringify(normalized)) throw Error('INJURY_PLAYER_REPORT_CONFLICT');
      unique.set(key, normalized);
    }
    const rows = [...unique.values()];
    return { ...result, status: rows.length ? 'AVAILABLE' : 'UNAVAILABLE', fetchedAt, sourceUpdatedAt, rows,
      latestWeek: rows.length ? Math.max(...rows.map(r => r.week)) : null, rowCount: rows.length,
      teamCount: new Set(rows.map(r => r.team)).size, reason: rows.length ? null : 'INJURY_ROWS_EMPTY' };
  } catch (error) { return { ...result, reason: error.message }; }
}

async function boundedText(response) {
  if (Number(response.headers?.get?.('content-length')) > MAX_BYTES) throw Error('INJURY_CSV_SIZE_INVALID');
  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text) > MAX_BYTES) throw Error('INJURY_CSV_SIZE_INVALID');
    return text;
  }
  const reader = response.body.getReader(), chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) throw Error('INJURY_CSV_SIZE_INVALID');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  return Buffer.concat(chunks).toString('utf8');
}

async function loadNflverseInjuryData(season) {
  if (!validSeason(season)) return { ...base(season), reason: 'INJURY_SEASON_INVALID' };
  const cache = globalThis.__edgeLabNflInjuryDataCache ||= new Map();
  const at = Date.now(), hit = cache.get(season);
  if (hit?.pending) return hit.pending;
  if (hit && at >= hit.at && at - hit.at < (hit.result.status === 'AVAILABLE' ? CACHE_MS : 60000)) return hit.result;
  const pending = (async () => {
    try {
      const response = await fetch(nflverseInjuriesUrl(season), { headers: { accept: 'text/csv,text/plain,application/octet-stream' }, cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw Error(`INJURY_SOURCE_HTTP_${response.status}`);
      const csv = await boundedText(response), fetchedAt = new Date(Date.now()).toISOString();
      const modified = response.headers?.get?.('last-modified');
      if (modified && !Number.isFinite(Date.parse(modified))) throw Error('INJURY_SOURCE_TIMESTAMP_INVALID');
      return parseNflInjuryCsv(csv, { season, fetchedAt, sourceUpdatedAt: modified ? new Date(modified).toISOString() : null });
    } catch (error) { return { ...base(season), reason: /^INJURY_/.test(error?.message) ? error.message : 'INJURY_SOURCE_FETCH_FAILED' }; }
  })();
  cache.set(season, { pending });
  const result = await pending;
  cache.set(season, { at: Date.now(), result });
  return result;
}

export async function loadNflInjuryData(season) {
  // The sources retain independent freshness/cache policies. A secondary-source
  // failure must neither discard the primary reports nor extend its deadline.
  const [primary, cbs] = await Promise.all([
    loadNflverseInjuryData(season),
    loadCbsNflInjuries(season).catch(() => ({
      contract: 'cbs-nfl-injury-evidence-v1', source: 'CBS_SPORTS',
      sourceUrl: CBS_NFL_INJURIES_URL, season, status: 'UNAVAILABLE',
      reason: 'CBS_SOURCE_UNAVAILABLE', fetchedAt: null, rows: [],
      publicationTimeKnown: false, productionEligible: false
    }))
  ]);
  return { ...primary, cbs };
}

export function nflInjurySourceHealth(data) {
  const { rows, cbs, ...health } = data || base(null);
  return { ...health, ...(cbs ? { cbs: cbsNflSourceHealth(cbs) } : {}) };
}

function nflverseInjuryEvidence({ data, schedule, season, homeTeam, awayTeam, startsAt, asOf, playerId = null, team = null } = {}) {
  const result = { source: 'nflverse_injuries', sourceUrl: data?.sourceUrl || null, status: 'UNAVAILABLE',
    reason: data?.reason || 'INJURY_SOURCE_UNAVAILABLE', fetchedAt: data?.fetchedAt || null,
    sourceUpdatedAt: data?.sourceUpdatedAt || null, publicationTimeKnown: false, reports: [],
    reportStatus: null, practiceStatus: null, healthyConfirmed: false, participationConfirmed: false,
    finalInactivesVerified: false, adjustmentApplied: false, evidenceOnly: true, productionEligible: false };
  const fail = reason => ({ ...result, reason });
  if (data?.contract !== CONTRACT || data.status !== 'AVAILABLE' || !Array.isArray(data.rows)) return result;
  const start = instant(startsAt), cutoff = instant(asOf), observed = instant(data.fetchedAt);
  if (![start, cutoff, observed].every(Number.isFinite) || cutoff >= start) return fail('INJURY_PREGAME_CUTOFF_INVALID');
  if (observed > cutoff) return fail('INJURY_NOT_OBSERVED_BEFORE_CUTOFF');
  if (cutoff - observed > MAX_RECEIPT_AGE_MS) return fail('INJURY_RECEIPT_STALE');
  if (data.sourceUpdatedAt && (instant(data.sourceUpdatedAt) > observed || !Number.isFinite(instant(data.sourceUpdatedAt)) || cutoff - instant(data.sourceUpdatedAt) > MAX_SOURCE_AGE_MS)) return fail('INJURY_SOURCE_STALE');
  const home = teamCode(homeTeam), away = teamCode(awayTeam);
  if (!home || !away || home === away || data.season !== season || !Array.isArray(schedule)) return fail('INJURY_GAME_IDENTITY_UNVERIFIED');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(start)).map(p => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const games = schedule.filter(g => Number(g.season) === season && g.gameday === date && teamCode(g.home_team) === home && teamCode(g.away_team) === away);
  if (games.length !== 1) return fail('INJURY_GAME_IDENTITY_UNVERIFIED');
  const game = games[0], week = Number(game.week), seasonType = game.game_type === 'REG' ? 'REG' : ['POST', 'WC', 'DIV', 'CON', 'SB'].includes(game.game_type) ? 'POST' : null;
  if (!Number.isInteger(week) || week < 1 || week > 22 || !seasonType ||
      (seasonType === 'REG' && week > 18) || (seasonType === 'POST' && week < 19) ||
      game.game_id !== `${season}_${String(week).padStart(2, '0')}_${away}_${home}`) return fail('INJURY_GAME_IDENTITY_UNVERIFIED');
  const selectedTeam = team === null ? null : teamCode(team);
  if (playerId !== null && (!/^00-\d{7}$/.test(playerId) || !selectedTeam || ![home, away].includes(selectedTeam))) return fail('INJURY_PLAYER_IDENTITY_UNVERIFIED');
  const reports = data.rows.filter(r => r.season === season && r.seasonType === seasonType && r.week === week &&
    [home, away].includes(r.team) && (playerId === null || r.playerId === playerId && r.team === selectedTeam));
  return { ...result, status: reports.length ? 'REPORT_OBSERVED' : 'NO_MATCHING_REPORT',
    reason: reports.length ? null : 'NO_REPORT_DOES_NOT_CONFIRM_HEALTH', gameId: game.game_id, season, week,
    reports, reportStatus: playerId !== null && reports.length === 1 ? reports[0].reportStatus : null,
    practiceStatus: playerId !== null && reports.length === 1 ? reports[0].practiceStatus : null };
}

export function nflInjuryEvidence(args = {}) {
  const primary = nflverseInjuryEvidence(args);
  if (!args.data?.cbs) return primary;
  // Only the existing validated primary game may authorize the secondary
  // crosswalk. All its current reports are supplied so duplicate names cannot
  // appear unique merely because this caller selected one player's GSIS ID.
  const games = primary.gameId && Array.isArray(args.schedule)
    ? args.schedule.filter(game => game.game_id === primary.gameId) : [];
  const game = games.length === 1 ? games[0] : null;
  const seasonType = game?.game_type === 'REG' ? 'REG' : 'POST';
  const teams = game ? [teamCode(game.home_team), teamCode(game.away_team)] : [];
  const bindingReports = game && Array.isArray(args.data.rows) ? args.data.rows.filter(report =>
    report.season === primary.season && report.week === primary.week &&
    report.seasonType === seasonType && teams.includes(report.team)) : [];
  const cbs = reconcileCbsNflInjuries({ data: args.data.cbs, reports: primary.reports,
    bindingReports, game, startsAt: args.startsAt, asOf: args.asOf,
    targetPlayerId: args.playerId ?? null, targetPlayerName: args.playerName ?? null });
  return { ...primary, cbs };
}
