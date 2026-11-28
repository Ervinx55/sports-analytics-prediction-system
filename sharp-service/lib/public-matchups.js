import { TEAM_REGISTRY } from '../team-registry.js';

// Public, explanation-only evidence. This module never reads odds, changes a
// forecast, or authorizes a play. URLs are fixed here, never supplied by clients.
export const PUBLIC_MATCHUP_CONTRACT = 'edge-public-matchups-v1';
export const MATCHUP_CACHE_MS = 30 * 60 * 1000;
export const MATCHUP_FAILURE_CACHE_MS = 10 * 60 * 1000;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_JSON_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8000;
export const PUBLIC_MATCHUP_SPORTS = Object.freeze(['NBA', 'NFL', 'NHL', 'MLB', 'CFB']);
const TEAM_COUNTS = Object.freeze({ NBA: 30, NFL: 32, NHL: 32, MLB: 30, CFB: null });
const TEAM_METRICS = Object.freeze({ NBA: 'pointsAllowed', NFL: 'pointsAllowed', NHL: 'goalsAllowed', MLB: 'runsAllowed', CFB: 'pointsAllowed' });
const ESPN_LEAGUE_IDS = Object.freeze({ NBA: '46', NFL: '28', NHL: '90', MLB: '10', CFB: '23' });
const NBA_POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];
const NFL_POSITIONS = ['QB', 'RB', 'WR', 'TE'];
const FF_TODAY_POSITIONS = Object.freeze({ QB: '10', RB: '20', WR: '30', TE: '40' });
const NBA_METRICS = Object.freeze({ PTS: 'points', REB: 'rebounds', AST: 'assists', '3PM': 'threesMade', STL: 'steals', BLK: 'blocks', TO: 'turnovers' });
const NFL_HEADERS = Object.freeze({
  QB: ['Pass Yds', 'Pass Int', 'Pass TD', 'Rush Att', 'Rush Yds', 'Rush TD', 'Pts'],
  RB: ['Rush Att', 'Rush Yds', 'Rush TD', 'Rec Num', 'Rec Yds', 'Rec TD', 'Rec Tar', 'Pts'],
  WR: ['Rec', 'Yds', 'TD', 'Tar', 'Pts'],
  TE: ['Rec', 'Yds', 'TD', 'Tar', 'Pts']
});
const NFL_METRICS = Object.freeze({
  'Pass Yds': 'passingYards', 'Pass Int': 'interceptions', 'Pass TD': 'passingTouchdowns',
  'Rush Att': 'rushingAttempts', 'Rush Yds': 'rushingYards', 'Rush TD': 'rushingTouchdowns',
  'Rec Num': 'receptions', 'Rec Yds': 'receivingYards', 'Rec TD': 'receivingTouchdowns', 'Rec Tar': 'targets',
  Rec: 'receptions', Yds: 'receivingYards', TD: 'receivingTouchdowns', Tar: 'targets'
});
export const PUBLIC_MATCHUP_SOURCES = Object.freeze({
  fantasyPros: 'https://www.fantasypros.com/daily-fantasy/nba/fanduel-defense-vs-position.php',
  nbaHouse: Object.freeze(Object.fromEntries(Object.keys(NBA_METRICS).map(stat => [stat, `https://nbahouse.net/defense-vs-position?stat=${stat}&tf=season`]))),
  footballDb: Object.freeze(Object.fromEntries(NFL_POSITIONS.map(position => [position, `https://www.footballdb.com/fantasy-football/points-allowed.html?pos=${position}`]))),
  ffToday: Object.freeze(Object.fromEntries(NFL_POSITIONS.map(position => [position, `https://www.fftoday.com/stats/fantasystats.php?GameWeek=Season&LeagueID=5&PosID=${FF_TODAY_POSITIONS[position]}&Side=Allowed`]))),
  espnStandings: Object.freeze(Object.fromEntries(Object.entries({ NBA: 'basketball/nba', NFL: 'football/nfl', NHL: 'hockey/nhl', MLB: 'baseball/mlb', CFB: 'football/college-football' }).map(([sport, path]) => [sport, `https://site.api.espn.com/apis/v2/sports/${path}/standings`])))
});
const ALLOWED_URLS = new Set([PUBLIC_MATCHUP_SOURCES.fantasyPros, ...Object.values(PUBLIC_MATCHUP_SOURCES.nbaHouse), ...Object.values(PUBLIC_MATCHUP_SOURCES.footballDb), ...Object.values(PUBLIC_MATCHUP_SOURCES.ffToday), ...Object.values(PUBLIC_MATCHUP_SOURCES.espnStandings)]);

function text(html = '') {
  return String(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&#(?:x([\da-f]+)|(\d+));/gi, (_, hex, dec) => {
      const value = parseInt(hex || dec, hex ? 16 : 10);
      return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : ' ';
    }).replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, ' ').trim();
}
function attribute(tag, name) {
  return tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? null;
}
function elements(html, name) {
  return [...String(html).matchAll(new RegExp(`<${name}\\b([^>]*)>([\\s\\S]*?)<\\/${name}>`, 'gi'))].map(match => ({ attributes: match[1], html: match[2] }));
}
function numeric(value) {
  const cleaned = text(value).replace(/,/g, '');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const number = Number(cleaned);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
function teamFor(sport, value) {
  const normalized = String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // Use exact full names or abbreviations, not ambiguous city-only aliases.
  const candidates = TEAM_REGISTRY.filter(team => team.sport === sport && [team.name, team.abbreviation, ...team.aliases.filter(alias => alias.includes(' ') && alias.split(' ').length >= 2 || /^[A-Z]{2,4}$/.test(alias))]
    .some(alias => alias.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized));
  if (candidates.length !== 1) return null;
  const team = candidates[0];
  const teamName = team.name === 'LA Clippers' ? 'Los Angeles Clippers' : team.name;
  return { teamId: `${teamName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${sport}`, teamName, teamAbbreviation: team.abbreviation };
}
function sourceResult(name, url, rows, details = {}) {
  return { rows, source: { name, url, status: rows.length ? 'AVAILABLE' : 'UNAVAILABLE', ...(rows.length ? {} : { reason: 'NO_VERIFIABLE_ROWS' }), rowCount: rows.length, cutoff: null, season: null, ...details } };
}
function emptySource(name, url, reason) { return sourceResult(name, url, [], { reason }); }
function evidenceRow(team, details) {
  return { ...team, classification: 'POSITION_ALLOWED', rank: null, rankOutOf: null, rankDirection: null, leagueAverage: null, ...details };
}
function uniqueRows(rows) {
  const map = new Map();
  const duplicates = new Set();
  for (const row of rows) {
    const key = [row.teamId, row.position, row.metric, row.windowLabel, row.sourceUrl].join('|');
    if (map.has(key)) duplicates.add(key);
    else map.set(key, row);
  }
  // A duplicate key is ambiguous even when its values happen to match.
  for (const key of duplicates) map.delete(key);
  return [...map.values()];
}
function addComparisons(rows, sport) {
  // CFB's registry includes multiple subdivisions; the FBS feed does not state
  // a league census. It supplies useful team facts, but no national rank/mean.
  const expectedTeams = TEAM_COUNTS[sport];
  if (!expectedTeams) return rows;
  const groups = new Map();
  for (const row of rows) {
    const key = [row.sourceUrl, row.position, row.metric, row.unit, row.windowLabel, row.cutoff].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const group of groups.values()) {
    if (group.length !== expectedTeams || new Set(group.map(row => row.teamId)).size !== expectedTeams) continue;
    const ordered = [...group].sort((a, b) => b.value - a.value || a.teamId.localeCompare(b.teamId));
    const average = group.reduce((sum, row) => sum + row.value, 0) / expectedTeams;
    for (const row of group) {
      row.rank = 1 + ordered.findIndex(candidate => candidate.value === row.value);
      row.rankOutOf = expectedTeams;
      row.rankDirection = 'MOST_ALLOWED_FIRST';
      row.leagueAverage = Number(average.toFixed(4));
      row.comparisonMethod = 'Unweighted mean and competition rank of all teams for this exact position, statistic, source and window; ties share rank.';
    }
  }
  return rows;
}

export function parseFantasyProsNba(html) {
  const sourceName = 'FantasyPros';
  const sourceUrl = PUBLIC_MATCHUP_SOURCES.fantasyPros;
  const heading = elements(html, 'h1').map(node => text(node.html)).find(value => /NBA Defense Vs\.? Position/i.test(value));
  const seasonMatch = heading?.match(/\b(20\d{2})\s*[-–]\s*(20\d{2})\b/);
  const table = elements(html, 'table').find(node => attribute(node.attributes, 'id') === 'data-table');
  if (!seasonMatch || !table) return emptySource(sourceName, sourceUrl, 'NBA_TABLE_OR_SEASON_NOT_IDENTIFIED');
  const season = `${seasonMatch[1]}-${seasonMatch[2].slice(2)}`;
  const header = elements(table.html, 'thead')[0];
  const headers = elements(header?.html || '', 'th').map(node => text(node.html));
  if (headers.join('|') !== ['Team', 'GP', ...Object.keys(NBA_METRICS), 'FD PTS'].join('|')) return emptySource(sourceName, sourceUrl, 'NBA_COLUMN_LABELS_CHANGED');
  const seasonOption = elements(html, 'option').find(node => attribute(node.attributes, 'value') === 'GC-0');
  if (text(seasonOption?.html) !== seasonMatch[1]) return emptySource(sourceName, sourceUrl, 'NBA_SEASON_WINDOW_NOT_IDENTIFIED');
  const rows = [];
  for (const row of elements(elements(table.html, 'tbody')[0]?.html || '', 'tr')) {
    const classes = (attribute(row.attributes, 'class') || '').split(/\s+/);
    const position = classes.filter(value => NBA_POSITIONS.includes(value));
    // ALL is a cross-position average, not a team total. Hidden TM has no
    // published definition. The Last 7/15/30 labels do not identify a unit.
    if (!classes.includes('GC-0') || classes.filter(value => /^GC-/.test(value)).length !== 1 || position.length !== 1) continue;
    const cells = elements(row.html, 'td');
    if (cells.length !== headers.length) continue;
    const nameWithoutBadge = text(cells[0].html.replace(/<span\b[^>]*>[\s\S]*?<\/span>/gi, ''));
    const team = teamFor('NBA', nameWithoutBadge);
    const games = numeric(cells[1].html);
    if (!team || !Number.isInteger(games) || games < 1 || games > 110) continue;
    for (const [index, stat] of Object.keys(NBA_METRICS).entries()) {
      const value = numeric(cells[index + 2].html);
      if (value === null) continue;
      rows.push(evidenceRow(team, {
        sport: 'NBA', position: position[0], metric: NBA_METRICS[stat], value,
        unit: 'provider_average', unitLabel: 'FantasyPros position average; denominator not stated',
        windowLabel: `${season} season`, cutoff: null, cutoffLabel: 'Game cutoff not published by source', season,
        sampleSize: games, sampleUnit: 'team games reported (GP)', sourceName, sourceUrl,
        method: 'Published FanDuel position bucket; source page does not define the average denominator or position-assignment method.',
        limitations: ['Average denominator not stated by source', 'Exact game cutoff not stated by source']
      }));
    }
  }
  return sourceResult(sourceName, sourceUrl, addComparisons(uniqueRows(rows), 'NBA'), {
    season, note: 'Season rows use explicit GC-0 and position classes. Fantasy points, ALL aggregates, hidden TM rows, and ambiguous rolling windows are excluded. Retrieval time is not the game cutoff.'
  });
}

export function parseNbaHouse(html, stat) {
  const sourceName = 'NBA House';
  const sourceUrl = PUBLIC_MATCHUP_SOURCES.nbaHouse[stat];
  if (!sourceUrl) return emptySource(sourceName, null, 'NBA_STAT_NOT_SUPPORTED');
  const description = elements(html, 'p').map(node => text(node.html)).find(value => /allowed per game to each position, season/i.test(value));
  const season = description?.match(/season\s+(20\d{2}-\d{2})\b/i)?.[1];
  const metricLabels = { PTS: 'Points', REB: 'Rebounds', AST: 'Assists', '3PM': '3-pointers made', STL: 'Steals', BLK: 'Blocks', TO: 'Turnovers' };
  const normalizedLabel = description?.split(' allowed per game')[0]?.toLowerCase();
  const aliases = stat === '3PM' ? ['3-pointers made', 'threes made', 'three-pointers made', '3pm', '3-pointers', 'threes'] : [metricLabels[stat].toLowerCase()];
  const table = elements(html, 'table').find(node => (attribute(node.attributes, 'class') || '').split(/\s+/).includes('dvp-table'));
  if (!season || !table || !aliases.includes(normalizedLabel)) return emptySource(sourceName, sourceUrl, 'NBA_HOUSE_UNIT_STAT_OR_SEASON_NOT_IDENTIFIED');
  const headers = elements(elements(table.html, 'thead')[0]?.html || '', 'th').map(node => text(node.html));
  if (headers.join('|') !== ['Team', ...NBA_POSITIONS.map(position => `vs ${position}`)].join('|')) return emptySource(sourceName, sourceUrl, 'NBA_HOUSE_POSITION_LABELS_CHANGED');
  const documentedPositionMethod = /Every opposing player counts for the position he played that night: starters for their slot in the starting lineup, the bench for their usual position\./i.test(text(html));
  const rows = [];
  for (const row of elements(elements(table.html, 'tbody')[0]?.html || '', 'tr')) {
    const team = teamFor('NBA', attribute(row.attributes, 'data-team'));
    const cells = elements(row.html, 'td');
    if (!team || cells.length !== headers.length) continue;
    for (let index = 0; index < NBA_POSITIONS.length; index++) {
      const cell = cells[index + 1];
      const value = numeric(attribute(cell.attributes, 'data-v') ?? elements(cell.html, 'strong')[0]?.html);
      if (value === null) continue;
      rows.push(evidenceRow(team, {
        sport: 'NBA', position: NBA_POSITIONS[index], metric: NBA_METRICS[stat], value,
        unit: 'per_game', unitLabel: 'allowed per game to the whole position group',
        windowLabel: `${season} season`, cutoff: null, cutoffLabel: 'Game cutoff not published by source', season,
        sampleSize: null, sampleUnit: null, sourceName, sourceUrl,
        method: documentedPositionMethod ? 'Opposing players grouped by position played that night: starters use their lineup slot and bench players their usual position.' : 'Position-group averages; position-assignment method not identified in the fetched page.',
        limitations: ['Exact game cutoff and team-specific game count not stated by source', ...(documentedPositionMethod ? [] : ['Position-assignment method not identified'])]
      }));
    }
  }
  return sourceResult(sourceName, sourceUrl, addComparisons(uniqueRows(rows), 'NBA'), { season, note: 'Source explicitly reports position-group averages per game; season window only. Retrieval time is not the game cutoff.' });
}

export function parseFootballDb(html, position) {
  const sourceName = 'The Football Database';
  const sourceUrl = PUBLIC_MATCHUP_SOURCES.footballDb[position];
  if (!sourceUrl) return emptySource(sourceName, null, 'NFL_POSITION_NOT_SUPPORTED');
  const cutoffMatch = text(html).match(/Stats are complete through Week\s+(\d{1,2})\s+of the\s+(20\d{2})\s+NFL regular season/i);
  const table = elements(html, 'table').find(node => text(node.html).includes(`Game Averages vs. ${position}`));
  if (!cutoffMatch || !table || Number(cutoffMatch[1]) < 1 || Number(cutoffMatch[1]) > 18) return emptySource(sourceName, sourceUrl, 'NFL_CUTOFF_OR_POSITION_TABLE_NOT_IDENTIFIED');
  const season = cutoffMatch[2];
  const cutoff = `${season} regular season through Week ${Number(cutoffMatch[1])}`;
  const headerRows = elements(elements(table.html, 'thead')[0]?.html || '', 'tr');
  if (headerRows.length !== 2) return emptySource(sourceName, sourceUrl, 'NFL_COLUMN_GROUPS_CHANGED');
  const groups = elements(headerRows[0].html, 'th');
  const expected = NFL_HEADERS[position];
  if (groups.length !== 3 || text(groups[1].html) !== `Season Totals vs. ${position}` || text(groups[2].html) !== `Game Averages vs. ${position}` || Number(attribute(groups[1].attributes, 'colspan')) !== expected.length + 1 || Number(attribute(groups[2].attributes, 'colspan')) !== expected.length) return emptySource(sourceName, sourceUrl, 'NFL_AVERAGE_COLUMNS_NOT_IDENTIFIED');
  const headers = elements(headerRows[1].html, 'th').map(node => text(node.html));
  if (headers.join('|') !== ['Team', 'Gms', ...expected, ...expected].join('|')) return emptySource(sourceName, sourceUrl, 'NFL_STAT_LABELS_CHANGED');
  const rows = [];
  for (const row of elements(elements(table.html, 'tbody')[0]?.html || '', 'tr')) {
    const cells = elements(row.html, 'td');
    if (cells.length !== headers.length || !new RegExp(`vs\\.\\s*${position}\\b`).test(text(cells[0].html))) continue;
    const fullName = elements(cells[0].html, 'span').find(node => (attribute(node.attributes, 'class') || '').split(/\s+/).includes('d-xl-inline'));
    const team = teamFor('NFL', text(fullName?.html));
    const games = numeric(cells[1].html);
    if (!team || !Number.isInteger(games) || games < 1 || games > 17) continue;
    for (let index = 0; index < expected.length - 1; index++) {
      const value = numeric(cells[2 + expected.length + index].html);
      const total = numeric(cells[2 + index].html);
      // A shifted table or changed unit must not silently become a per-game fact.
      if (value === null || total === null || Math.abs(total / games - value) > 0.051) continue;
      rows.push(evidenceRow(team, {
        sport: 'NFL', position, metric: NFL_METRICS[expected[index]], value,
        unit: 'per_game', unitLabel: 'allowed per game to the whole position group',
        windowLabel: `${season} regular season`, cutoff, cutoffLabel: `Through Week ${Number(cutoffMatch[1])}, ${season} regular season`, season,
        sampleSize: games, sampleUnit: 'team games', sourceName, sourceUrl,
        method: 'Raw statistical game-average column for all opposing players at the stated position; checked against the season total and games played.', limitations: []
      }));
    }
  }
  return sourceResult(sourceName, sourceUrl, addComparisons(uniqueRows(rows), 'NFL'), { season, cutoff, note: `Raw position-group statistics, ${cutoff}. Fantasy points are excluded.` });
}

export function parseFfToday(html, position) {
  const sourceName = 'FF Today', sourceUrl = PUBLIC_MATCHUP_SOURCES.ffToday[position];
  if (!sourceUrl) return emptySource(sourceName, null, 'NFL_POSITION_NOT_SUPPORTED');
  const positionName = { QB: 'Quarterback', RB: 'Running Back', WR: 'Wide Receiver', TE: 'Tight End' }[position];
  const title = text(elements(html, 'title')[0]?.html);
  const season = title.match(new RegExp(`^${positionName}: (20\\d{2}) FF Points Allowed, Regular Season - FF Today$`))?.[1];
  if (!season) return emptySource(sourceName, sourceUrl, 'NFL_POSITION_OR_SEASON_NOT_IDENTIFIED');
  const selectedSeason = elements(html, 'option').some(option => {
    if (!/\bselected\b/i.test(option.attributes) || text(option.html) !== season) return false;
    try {
      const url = new URL(text(attribute(option.attributes, 'value')), sourceUrl);
      return url.origin === 'https://www.fftoday.com' && url.pathname === '/stats/fantasystats.php' && url.searchParams.get('Season') === season && url.searchParams.get('GameWeek') === 'Season' && url.searchParams.get('PosID') === FF_TODAY_POSITIONS[position] && url.searchParams.get('Side') === 'Allowed';
    } catch { return false; }
  });
  if (!selectedSeason) return emptySource(sourceName, sourceUrl, 'NFL_SEASON_TOTAL_WINDOW_NOT_IDENTIFIED');
  // FF Today's layout has nested page tables. Select its explicitly labeled
  // statistics table, not an outer layout table or a row's ordinal position.
  const tables = [...String(html).matchAll(/<table\b[^>]*>\s*(<tr\b[^>]*\bclass\s*=\s*['"]tablehdr['"][\s\S]*?)<\/table>/gi)];
  if (tables.length !== 1) return emptySource(sourceName, sourceUrl, 'NFL_RAW_STAT_TABLE_NOT_IDENTIFIED');
  const tableRows = elements(tables[0][1], 'tr'), groups = elements(tableRows[0]?.html || '', 'td');
  const expectedGroups = position === 'QB' ? [['', 2], ['Passing', 5], ['Rushing', 3], ['Fantasy', 2]] : [['', 2], ['Rushing', 3], ['Receiving', 3], ['Fantasy', 2]];
  if (groups.length !== expectedGroups.length || groups.some((group, index) => text(group.html) !== expectedGroups[index][0] || Number(attribute(group.attributes, 'colspan')) !== expectedGroups[index][1])) return emptySource(sourceName, sourceUrl, 'NFL_RAW_STAT_GROUPS_CHANGED');
  const expectedHeaders = position === 'QB' ? ['Team', 'G', 'Cmp', 'Att', 'Yard', 'TD', 'INT', 'Att', 'Yard', 'TD', 'FPts', 'FPts/G'] : ['Team', 'G', 'Att', 'Yard', 'TD', 'Rec', 'Yard', 'TD', 'FPts', 'FPts/G'];
  const headers = elements(tableRows[1]?.html || '', 'td').map(cell => text(cell.html));
  if (headers.join('|') !== expectedHeaders.join('|')) return emptySource(sourceName, sourceUrl, 'NFL_RAW_STAT_COLUMNS_CHANGED');
  const columns = position === 'QB' ? [[4, 'passingYards'], [5, 'passingTouchdowns'], [6, 'interceptions'], [7, 'rushingAttempts'], [8, 'rushingYards'], [9, 'rushingTouchdowns']] : [[2, 'rushingAttempts'], [3, 'rushingYards'], [4, 'rushingTouchdowns'], [5, 'receptions'], [6, 'receivingYards'], [7, 'receivingTouchdowns']];
  const supportedMetrics = new Set(NFL_HEADERS[position].map(header => NFL_METRICS[header]).filter(Boolean));
  const rows = [], rawTeams = new Set();
  let identifiedRows = 0;
  for (const row of tableRows.slice(2)) {
    const cells = elements(row.html, 'td');
    if (cells.length !== expectedHeaders.length) continue;
    const links = elements(cells[0].html, 'a');
    if (links.length !== 1) continue;
    const nickname = text(links[0].html).match(new RegExp(`^(.+) vs\\. ${position}$`))?.[1];
    if (!nickname) continue;
    try {
      const url = new URL(text(attribute(links[0].attributes, 'href')), sourceUrl);
      if (url.origin !== 'https://www.fftoday.com' || url.pathname !== '/stats/fantasystats.php' || url.searchParams.get('Season') !== season || url.searchParams.get('PosID') !== FF_TODAY_POSITIONS[position] || url.searchParams.get('Side') !== 'Allowed' || !/^\d+$/.test(url.searchParams.get('TeamID') || '')) continue;
    } catch { continue; }
    identifiedRows++;
    rawTeams.add(nickname);
    // The source uses NFL nicknames. Require one exact suffix in the NFL
    // registry, never a city guess or an unrelated provider's numeric ID.
    const matches = TEAM_REGISTRY.filter(team => team.sport === 'NFL' && team.name.endsWith(` ${nickname}`));
    const team = matches.length === 1 ? teamFor('NFL', matches[0].name) : null;
    const games = numeric(cells[1].html);
    if (!team || !Number.isInteger(games) || games < 1 || games > 17) continue;
    for (const [index, metric] of columns) {
      if (!supportedMetrics.has(metric)) continue;
      const total = numeric(cells[index].html);
      if (!Number.isInteger(total)) continue;
      rows.push(evidenceRow(team, {
        sport: 'NFL', position, metric, value: total / games, total,
        unit: 'per_game', unitLabel: 'allowed per game to the whole position group',
        windowLabel: `${season} regular season`, cutoff: null, cutoffLabel: 'Exact game/week cutoff not published by source', season,
        sampleSize: games, sampleUnit: 'team games', sourceName, sourceUrl,
        method: 'Computed from the explicitly selected regular-season raw statistical total divided by G (games). All opposing players at the stated position; fantasy-point columns and their ranking are excluded.',
        limitations: ['Exact game/week cutoff not stated by source', ...(position === 'QB' ? [] : ['Targets are not supplied by this source'])]
      }));
    }
  }
  const verified = uniqueRows(rows);
  const comparable = identifiedRows === TEAM_COUNTS.NFL && rawTeams.size === TEAM_COUNTS.NFL ? addComparisons(verified, 'NFL') : verified;
  return sourceResult(sourceName, sourceUrl, comparable, { season, note: 'Regular-season raw totals divided by each team’s reported games. Exact game/week cutoff and targets are not published; fantasy-point columns are excluded.' });
}

function finiteStat(value) { return typeof value === 'number' && Number.isFinite(value) && value >= 0; }
function espnStat(stats, name, type) {
  const matches = stats.filter(stat => stat?.name === name && stat?.type === type);
  return matches.length === 1 ? matches[0] : null;
}
function espnTeam(sport, raw) {
  const registrySport = sport === 'CFB' ? 'NCAAF' : sport;
  const matches = TEAM_REGISTRY.filter(team => team.sport === registrySport && team.espnTeamId === raw?.id);
  if (matches.length !== 1) return null;
  const team = matches[0], normalized = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (![team.name, ...team.aliases].some(name => normalized(name) === normalized(raw.displayName))) return null;
  const teamName = team.name === 'LA Clippers' ? 'Los Angeles Clippers' : team.name;
  return { teamId: `${teamName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${sport}`, teamName, teamAbbreviation: team.abbreviation, espnTeamId: team.espnTeamId };
}
function espnGames(stats) {
  const explicit = espnStat(stats, 'gamesPlayed', 'gamesplayed');
  const record = espnStat(stats, 'overall', 'total');
  const parts = /^\d{1,3}-\d{1,3}(?:-\d{1,3})?$/.test(record?.summary || '') ? record.summary.split('-').map(Number) : null;
  const recordGames = parts?.reduce((sum, part) => sum + part, 0);
  if (explicit && (!Number.isInteger(explicit.value) || explicit.value < 1 || !/games played/i.test(`${explicit.displayName} ${explicit.description}`))) return null;
  if (!explicit && !parts) return null;
  if (explicit && parts && explicit.value !== recordGames) return null;
  const wins = espnStat(stats, 'wins', 'wins'), losses = espnStat(stats, 'losses', 'losses');
  if (parts && ((wins && wins.value !== parts[0]) || (losses && losses.value !== parts[1]))) return null;
  const ties = espnStat(stats, 'ties', 'ties'), overtimeLosses = espnStat(stats, 'otLosses', 'otlosses');
  if (parts && ((ties && ties.value !== (parts[2] ?? 0)) || (overtimeLosses && overtimeLosses.value !== (parts[2] ?? 0)))) return null;
  const games = explicit?.value ?? recordGames;
  return Number.isInteger(games) && games > 0 && games <= 190 ? { games, method: explicit ? 'ESPN games-played field' : 'Sum of the explicitly labeled overall season record' } : null;
}

export function parseEspnStandings(payload, sport) {
  const sourceName = 'ESPN standings', sourceUrl = PUBLIC_MATCHUP_SOURCES.espnStandings[sport];
  if (!sourceUrl) return emptySource(sourceName, null, 'TEAM_SPORT_NOT_SUPPORTED');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !String(payload.uid || '').includes(`~l:${ESPN_LEAGUE_IDS[sport]}~`) || (sport === 'CFB' && payload.name !== 'FBS')) return emptySource(sourceName, sourceUrl, 'TEAM_LEAGUE_NOT_IDENTIFIED');
  const containers = [], seen = new Set();
  function visit(node, depth = 0) {
    if (!node || typeof node !== 'object' || seen.has(node) || depth > 4 || seen.size > 100) return;
    seen.add(node);
    if (node.standings) containers.push(node.standings);
    if (Array.isArray(node.children)) for (const child of node.children) visit(child, depth + 1);
  }
  visit(payload);
  if (!containers.length || containers.some(container => container.name !== 'overall' || container.seasonType !== 2 || !Number.isInteger(container.season) || container.season < 2000 || container.season > 2100 || !Array.isArray(container.entries))) return emptySource(sourceName, sourceUrl, 'TEAM_REGULAR_SEASON_WINDOW_NOT_IDENTIFIED');
  const windows = new Set(containers.map(container => `${container.season}|${container.seasonDisplayName}`));
  if (windows.size !== 1) return emptySource(sourceName, sourceUrl, 'TEAM_SEASON_WINDOWS_CONFLICT');
  // Container metadata describes these entries. In the MLB offseason the root
  // season already names next year while the standings still explicitly say 2026.
  const season = containers[0].seasonDisplayName, seasonYear = containers[0].season;
  if (typeof season !== 'string' || (['NBA', 'NHL'].includes(sport) ? season !== `${seasonYear - 1}-${String(seasonYear).slice(2)}` : season !== String(seasonYear))) return emptySource(sourceName, sourceUrl, 'TEAM_SEASON_LABEL_NOT_IDENTIFIED');
  const entries = containers.flatMap(container => container.entries);
  if (!entries.length || entries.length > 750) return emptySource(sourceName, sourceUrl, 'TEAM_ENTRY_COUNT_INVALID');
  const rows = [], noun = sport === 'NHL' ? 'goals' : sport === 'MLB' ? 'runs' : 'points';
  const totalLabel = sport === 'NHL' ? 'Goals Against' : sport === 'MLB' ? 'Runs Allowed' : 'Points Against';
  for (const entry of entries) {
    const team = espnTeam(sport, entry.team), stats = entry.stats;
    if (!team || !Array.isArray(stats) || stats.length > 300) continue;
    if (['gamesPlayed|gamesplayed', 'overall|total', 'pointsAgainst|pointsagainst', 'avgPointsAgainst|avgpointsagainst'].some(key => stats.filter(stat => `${stat?.name}|${stat?.type}` === key).length > 1)) continue;
    const sample = espnGames(stats);
    if (!sample) continue;
    const total = espnStat(stats, 'pointsAgainst', 'pointsagainst'), average = espnStat(stats, 'avgPointsAgainst', 'avgpointsagainst');
    const validTotal = total?.displayName === totalLabel && Number.isInteger(total.value) && total.value >= 0;
    const validAverage = average?.displayName === (sport === 'MLB' ? 'Average Runs Allowed' : 'Opponent Points Per Game') && finiteStat(average.value) && !['NHL', 'NFL', 'CFB'].includes(sport);
    if (!validTotal && !validAverage) continue;
    if (total && !validTotal || average && !validAverage) continue;
    if (validTotal && validAverage && Math.abs(total.value / sample.games - average.value) > 0.051) continue;
    const value = validAverage ? average.value : total.value / sample.games;
    rows.push(evidenceRow(team, {
      sport, classification: 'TEAM_ALLOWED', position: 'TEAM', metric: TEAM_METRICS[sport], value,
      unit: 'per_game', unitLabel: `${noun} allowed per team game`, windowLabel: `${season} regular season standings`,
      season, seasonYear, cutoff: null, cutoffLabel: 'Exact game cutoff not published; standings snapshot',
      sampleSize: sample.games, sampleUnit: 'team games', sourceName, sourceUrl,
      method: `${validAverage ? 'Explicit ESPN per-game average, checked against the total when supplied' : `Explicit ${noun}-against season total divided by games played`}. Games: ${sample.method}. Overall regular season only.`,
      limitations: ['Scoring allowance is not adjusted for opponent strength or pace', 'Exact game cutoff not stated by source', ...(sport === 'CFB' ? ['No national rank or league average: complete FBS comparison population not independently validated'] : [])]
    }));
  }
  const reportedTeamCount = new Set(entries.map(entry => entry.team?.id).filter(Boolean)).size;
  const verifiedRows = uniqueRows(rows);
  const comparableRows = entries.length === TEAM_COUNTS[sport] && reportedTeamCount === entries.length ? addComparisons(verifiedRows, sport) : verifiedRows;
  return sourceResult(sourceName, sourceUrl, comparableRows, {
    season, seasonYear, classification: 'TEAM_ALLOWED', reportedTeamCount,
    note: `${season} regular-season team allowance from explicitly labeled overall standings. Container season metadata is used; retrieval time is not a game cutoff.`
  });
}

async function readPublicText(url, fetchImpl, timeoutMs, format = 'html') {
  if (!ALLOWED_URLS.has(url)) throw new Error('SOURCE_NOT_ALLOWLISTED');
  const maxBytes = format === 'json' ? MAX_JSON_BYTES : MAX_HTML_BYTES;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Refuse redirects as well as arbitrary URLs. No cookies, accounts or
    // browser challenges are involved in this ordinary public request.
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: controller.signal, headers: { Accept: format === 'json' ? 'application/json' : 'text/html' } });
    if (!response.ok) throw new Error(`SOURCE_HTTP_${response.status}`);
    if (response.url && response.url !== url) throw new Error('SOURCE_REDIRECT_NOT_ALLOWED');
    if (!(format === 'json' ? /application\/json/i : /text\/html|application\/xhtml\+xml/i).test(response.headers?.get?.('content-type') || '')) throw new Error(format === 'json' ? 'SOURCE_CONTENT_TYPE_NOT_JSON' : 'SOURCE_CONTENT_TYPE_NOT_HTML');
    const contentLength = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) throw new Error('SOURCE_PAYLOAD_TOO_LARGE');
    if (!response.body?.getReader) throw new Error('SOURCE_STREAM_NOT_AVAILABLE');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let html = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) throw new Error('SOURCE_PAYLOAD_TOO_LARGE');
        html += decoder.decode(value, { stream: true });
      }
      return html + decoder.decode();
    } finally { await reader.cancel().catch(() => {}); }
  } catch (error) {
    if (controller.signal.aborted) throw new Error('SOURCE_TIMEOUT');
    if (/^SOURCE_[A-Z_]+(?:_\d{3})?$/.test(error?.message || '')) throw error;
    throw new Error('SOURCE_FETCH_FAILED');
  } finally { clearTimeout(timeout); }
}

function coverageFor(sport, rows, sourceResults = []) {
  const positions = sport === 'NBA' ? NBA_POSITIONS : sport === 'NFL' ? NFL_POSITIONS : [];
  const expectedTeams = TEAM_COUNTS[sport];
  const positionRows = rows.filter(row => row.classification === 'POSITION_ALLOWED');
  const teamRows = rows.filter(row => row.classification === 'TEAM_ALLOWED');
  const positionMissing = [], teamMissing = [];
  for (const position of positions) {
    const metrics = sport === 'NBA' ? Object.values(NBA_METRICS) : NFL_HEADERS[position].slice(0, -1).map(header => NFL_METRICS[header]);
    for (const metric of metrics) {
      const count = new Set(positionRows.filter(row => row.position === position && row.metric === metric).map(row => row.teamId)).size;
      if (count < expectedTeams) positionMissing.push(`${position} ${metric}: ${count}/${expectedTeams} teams available`);
    }
  }
  const teamCount = new Set(teamRows.map(row => row.teamId)).size;
  const reportedTeams = sourceResults.find(result => result.source.url === PUBLIC_MATCHUP_SOURCES.espnStandings[sport])?.source.reportedTeamCount ?? null;
  if (expectedTeams && teamCount < expectedTeams) teamMissing.push(`TEAM ${TEAM_METRICS[sport]}: ${teamCount}/${expectedTeams} teams available`);
  else if (!teamCount) teamMissing.push(`TEAM ${TEAM_METRICS[sport]}: no verified team rows available`);
  else if (reportedTeams && teamCount < reportedTeams) teamMissing.push(`TEAM ${TEAM_METRICS[sport]}: ${teamCount}/${reportedTeams} reported teams verified`);
  return {
    positions: [...new Set(positionRows.map(row => row.position))], metrics: [...new Set(rows.map(row => row.metric))],
    teamCount: new Set(rows.map(row => row.teamId)).size, expectedTeams, missing: [...positionMissing, ...teamMissing], teamTotalsAvailable: teamCount > 0,
    positionCoverage: { positions: [...new Set(positionRows.map(row => row.position))], teamCount: new Set(positionRows.map(row => row.teamId)).size, expectedTeams: positions.length ? expectedTeams : null, missing: positionMissing },
    teamCoverage: { metric: TEAM_METRICS[sport], teamCount, expectedTeams, reportedTeams, missing: teamMissing }
  };
}
function dataset(sport, fetchedAt, results, ttl) {
  const rows = results.flatMap(result => result.rows).map(row => ({ ...row, asOf: fetchedAt }));
  const coverage = coverageFor(sport, rows, results);
  return {
    contract: PUBLIC_MATCHUP_CONTRACT, sport, status: rows.length ? coverage.missing.length ? 'PARTIAL' : 'AVAILABLE' : 'UNAVAILABLE',
    fetchedAt, expiresAt: new Date(Date.parse(fetchedAt) + ttl).toISOString(), explanationOnly: true, productionEligible: false, productionWeight: 0,
    coverage, sources: results.map(result => ({ ...result.source, fetchedAt })), rows,
    limitations: ['Position-group allowance is matchup context, not an individual player projection or a hit probability.', 'Team allowance comes from separately labeled team standings; position buckets are never added to create a team total.']
  };
}

export function createPublicMatchupService({ fetchImpl = (...args) => fetch(...args), now = () => Date.now(), timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const cache = new Map();
  const inFlight = new Map();
  async function collect(name, url, parser, format = 'html') {
    try {
      const body = await readPublicText(url, fetchImpl, timeoutMs, format);
      let payload = body;
      if (format === 'json') {
        try { payload = JSON.parse(body); } catch { throw new Error('SOURCE_JSON_INVALID'); }
      }
      return parser(payload);
    }
    catch (error) { return emptySource(name, url, error.message); }
  }
  async function refresh(sport) {
    // One league-wide first-party standings request, independent of DvP
    // providers. A position-feed outage must not hide team game evidence.
    const teams = collect('ESPN standings', PUBLIC_MATCHUP_SOURCES.espnStandings[sport], payload => parseEspnStandings(payload, sport), 'json');
    let results;
    if (sport === 'NBA') {
      const primary = await collect('FantasyPros', PUBLIC_MATCHUP_SOURCES.fantasyPros, parseFantasyProsNba);
      results = [primary];
      if (!primary.rows.length) {
        const fallback = await Promise.all(Object.entries(PUBLIC_MATCHUP_SOURCES.nbaHouse).map(([stat, url]) => collect('NBA House', url, html => parseNbaHouse(html, stat))));
        results.push(...fallback);
      }
    } else if (sport === 'NFL') {
      results = await Promise.all(NFL_POSITIONS.map(position => collect('The Football Database', PUBLIC_MATCHUP_SOURCES.footballDb[position], html => parseFootballDb(html, position))));
      // Some hosting networks receive a public-access refusal from FootballDB.
      // Use a different publisher once; never retry, disguise or bypass it.
      const fallbackPositions = NFL_POSITIONS.filter((position, index) => !results[index].rows.length);
      results.push(...await Promise.all(fallbackPositions.map(position => collect('FF Today', PUBLIC_MATCHUP_SOURCES.ffToday[position], html => parseFfToday(html, position)))));
    } else results = [];
    results.push(await teams);
    const ttl = results.some(result => result.rows.length) ? MATCHUP_CACHE_MS : MATCHUP_FAILURE_CACHE_MS;
    const fetchedAt = new Date(now()).toISOString();
    const result = dataset(sport, fetchedAt, results, ttl);
    cache.set(sport, { expiresAt: now() + ttl, result });
    return result;
  }
  return {
    async get(sportInput) {
      const input = typeof sportInput === 'string' ? sportInput.trim().toUpperCase() : '';
      const sport = input === 'NCAAF' ? 'CFB' : input;
      if (!PUBLIC_MATCHUP_SPORTS.includes(sport)) return { contract: PUBLIC_MATCHUP_CONTRACT, sport, status: 'UNSUPPORTED', reason: 'Public team datasets are connected for NBA, NFL, NHL, MLB and CFB; position datasets for NBA and NFL.', fetchedAt: null, expiresAt: null, explanationOnly: true, productionEligible: false, productionWeight: 0, coverage: { positions: [], metrics: [], teamCount: 0, missing: ['Public matchup dataset not connected for this sport'], teamTotalsAvailable: false }, sources: [], rows: [] };
      const entry = cache.get(sport);
      if (entry && entry.expiresAt > now()) return entry.result;
      if (inFlight.has(sport)) return inFlight.get(sport);
      const promise = refresh(sport).finally(() => inFlight.delete(sport));
      inFlight.set(sport, promise);
      return promise;
    }
  };
}

export const publicMatchupService = createPublicMatchupService();
