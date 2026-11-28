import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  parseNflversePositionStats, collectNflversePositionStats,
  NFLVERSE_GAMES_URL, nflversePlayerStatsUrl
} from '../../sharp-service/lib/public-nflverse-matchups.js';

// Synthetic weekly records: every zero below is an explicit source cell.
const NOW = Date.parse('2026-11-28T20:00:00Z');
const POSITIONS = ['QB', 'RB', 'WR', 'TE'];
const RAW_FIELDS = [
  'passing_yards', 'passing_tds', 'passing_interceptions', 'carries',
  'rushing_yards', 'rushing_tds', 'receptions', 'receiving_yards',
  'receiving_tds', 'targets'
];
const PLAYER_HEADERS = [
  'player_id', 'position', 'season', 'week', 'season_type', 'team',
  'opponent_team', 'game_id', ...RAW_FIELDS
];
const SCHEDULE_HEADERS = [
  'game_id', 'season', 'game_type', 'week', 'gameday', 'gametime',
  'away_team', 'home_team', 'away_score', 'home_score', 'result'
];
const csv = (headers, rows) => [headers.join(','), ...rows.map(row => headers.map(key => {
  const value = String(row[key] ?? '');
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}).join(','))].join('\n');
const game = (week = 10, away = 'KC', home = 'DEN', date = '2026-11-15') => ({
  game_id: `2026_${String(week).padStart(2, '0')}_${away}_${home}`,
  season: '2026', game_type: 'REG', week: String(week), gameday: date,
  gametime: '16:25', away_team: away, home_team: home,
  away_score: '10', home_score: '20', result: '10'
});
const player = (match, team, position, suffix = '') => ({
  player_id: `${team}-${position}${suffix}`, position, season: match.season,
  week: match.week, season_type: match.game_type, team,
  opponent_team: match.home_team === team ? match.away_team : match.home_team,
  game_id: match.game_id, ...Object.fromEntries(RAW_FIELDS.map(key => [key, '0']))
});
const records = match => [match.away_team, match.home_team]
  .flatMap(team => POSITIONS.map(position => player(match, team, position)));
const parse = (matches, players = matches.flatMap(records), options = {}) =>
  parseNflversePositionStats(csv(PLAYER_HEADERS, players), csv(SCHEDULE_HEADERS, matches), { season: 2026, now: NOW, ...options });
const metric = (result, defense = 'DEN', position = 'TE', stat = 'receivingYards') =>
  result.rows.find(row => row.teamAbbreviation === defense && row.position === position && row.metric === stat);

test('NFLverse aggregates every opposing player in the position and divides by team games', () => {
  const match = game();
  const players = records(match);
  Object.assign(players.find(row => row.team === 'KC' && row.position === 'TE'), { receiving_yards: '50', receptions: '4', targets: '5' });
  players.push({ ...player(match, 'KC', 'TE', '-second'), receiving_yards: '20', receptions: '2', targets: '3' });
  const result = parse([match], players);
  assert.equal(metric(result)?.value, 70);
  assert.equal(metric(result)?.sampleSize, 1);
  assert.equal(metric(result, 'DEN', 'TE', 'receptions')?.value, 6);
  assert.equal(metric(result, 'DEN', 'TE', 'targets')?.value, 8);
  assert.equal(metric(result, 'KC')?.value, 0, 'allowance belongs to the opponent defense');
  assert.equal(metric(result)?.unit, 'per_game');
  assert.equal(metric(result)?.classification, 'POSITION_ALLOWED');
  assert.equal(metric(result)?.rank, null, 'two teams cannot establish a league rank');
  assert.match(String(result.source.cutoff), /2026-11-15/);
  assert.ok(result.rows.every(row => !/fantasy|fpts/i.test(row.metric)));
});

test('NFLverse includes explicit zero-stat games in the full schedule denominator', () => {
  const matches = [game(), game(11, 'BAL', 'DEN', '2026-11-22')];
  const players = matches.flatMap(records);
  players.find(row => row.team === 'KC' && row.position === 'TE').receiving_yards = '70';
  const result = parse(matches, players);
  assert.equal(metric(result)?.value, 35);
  assert.equal(metric(result)?.sampleSize, 2);
  assert.match(String(result.source.cutoff), /2026-11-22/);
});

test('NFLverse withholds an affected defense when an eligible schedule game has no stats', () => {
  const matches = [game(), game(11, 'BAL', 'DEN', '2026-11-22')];
  const result = parse(matches, records(matches[0]));
  assert.equal(metric(result), undefined, 'missing game may not disappear from the denominator');
  assert.ok(result.rows.every(row => row.teamAbbreviation !== 'DEN'));
});

test('NFLverse missing position rows are unknown while explicitly present zero rows are valid', () => {
  const matches = [game(), game(11, 'BAL', 'DEN', '2026-11-22')];
  const players = matches.flatMap(records).filter(row => !(row.team === 'BAL' && row.position === 'TE'));
  const result = parse(matches, players);
  assert.equal(metric(result), undefined);
  assert.equal(metric(result, 'DEN', 'QB', 'passingYards')?.value, 0);
  assert.equal(metric(result, 'DEN', 'QB', 'passingYards')?.sampleSize, 2);
});

test('NFLverse blank and malformed raw values withhold only the affected statistic', () => {
  const match = game();
  for (const missing of ['', 'NA', 'NaN', 'Infinity']) {
    const players = records(match);
    Object.assign(players.find(row => row.team === 'KC' && row.position === 'TE'), { receiving_yards: missing, receptions: '3' });
    const result = parse([match], players);
    assert.equal(metric(result), undefined, `unknown yards ${JSON.stringify(missing)} must not become zero`);
    assert.equal(metric(result, 'DEN', 'TE', 'receptions')?.value, 3);
  }
});

test('NFLverse duplicate player/game records invalidate the affected game instead of double counting', () => {
  const match = game();
  const players = records(match);
  const duplicate = { ...players.find(row => row.team === 'KC' && row.position === 'TE'), receiving_yards: '99' };
  const result = parse([match], [...players, duplicate]);
  assert.equal(metric(result), undefined);
  assert.equal(result.rows.length, 0);
});

test('NFLverse rejects mismatched team/opponent and week joins even when the game ID exists', () => {
  const match = game();
  for (const patch of [{ team: 'BAL' }, { opponent_team: 'BAL' }, { week: '11' }]) {
    const players = records(match);
    Object.assign(players.find(row => row.team === 'KC' && row.position === 'TE'), patch);
    const result = parse([match], players);
    assert.equal(metric(result), undefined, `invalid join ${JSON.stringify(patch)}`);
    assert.equal(result.rows.length, 0);
  }
});

test('NFLverse excludes current Eastern date, future dates, and postseason rows', () => {
  const previous = game(12, 'KC', 'DEN', '2026-11-26');
  const current = game(12, 'BAL', 'DEN', '2026-11-27');
  const future = game(13, 'BUF', 'DEN', '2026-11-28');
  const postseason = { ...game(19, 'CIN', 'DEN', '2026-11-25'), game_type: 'POST' };
  const matches = [previous, current, future, postseason];
  const players = matches.flatMap(records);
  for (const row of players.filter(row => row.opponent_team === 'DEN' && row.position === 'TE')) row.receiving_yards = row.game_id === previous.game_id ? '44' : '999';
  // UTC has rolled over; the source's Eastern calendar day is still Nov 27.
  const result = parse(matches, players, { now: Date.parse('2026-11-28T02:00:00Z') });
  assert.equal(metric(result)?.value, 44);
  assert.equal(metric(result)?.sampleSize, 1);
  assert.match(String(result.source.cutoff), /2026-11-26/);
});

test('NFLverse requires completed score/result agreement before a game contributes', () => {
  const complete = game();
  for (const patch of [{ home_score: '' }, { away_score: '' }, { result: '' }, { result: '99' }]) {
    const incomplete = { ...game(11, 'BAL', 'DEN', '2026-11-22'), ...patch };
    const result = parse([complete, incomplete]);
    assert.ok(result.rows.length === 0 || metric(result)?.sampleSize === 1,
      'an inconsistent result may fail the source closed, but may never add a game');
  }
});

test('NFLverse preserves literal position groups and normalizes only explicit team code aliases', () => {
  const match = game(10, 'LA', 'WAS');
  const players = records(match);
  players.find(row => row.team === 'LA' && row.position === 'TE').receiving_yards = '37';
  players.push({ ...player(match, 'LA', 'FB'), receiving_yards: '99', carries: '9', rushing_yards: '45' });
  const result = parse([match], players);
  assert.equal(metric(result, 'WSH')?.value, 37);
  assert.equal(metric(result, 'WSH')?.teamId, 'WASHINGTON_COMMANDERS_NFL');
  assert.equal(metric(result, 'WSH', 'RB', 'rushingYards')?.value, 0, 'FB is never silently reassigned to RB');
  assert.ok(result.rows.some(row => row.teamAbbreviation === 'LAR'));
  assert.ok(result.rows.every(row => POSITIONS.includes(row.position)));
});

test('NFLverse does not assign unpositioned offensive production to a guessed position or zero', () => {
  const match = game();
  const players = records(match);
  players.push({ ...player(match, 'KC', '', '-unknown'), receiving_yards: '17' });
  assert.equal(metric(parse([match], players)), undefined);
});

test('NFLverse ignores anonymous unpositioned rows only when every offensive field is explicitly zero', () => {
  const match = game();
  const anonymous = { ...player(match, 'KC', ''), player_id: '' };
  const complete = records(match);
  complete.find(row => row.team === 'KC' && row.position === 'TE').receiving_yards = '70';
  const result = parse([match], [...complete, anonymous, { ...anonymous }]);
  assert.equal(metric(result)?.value, 70);
  assert.equal(metric(result)?.sampleSize, 1);
  assert.equal(result.rows.length, parse([match], complete).rows.length);
  for (const patch of [{ passing_yards: '' }, { targets: '1' }, { receiving_yards: '-1' }, { position: 'TE' }]) {
    assert.equal(parse([match], [...complete, { ...anonymous, ...patch }]).rows.length, 0,
      `anonymous exception must reject ${JSON.stringify(patch)}`);
  }
});

test('NFLverse anonymous zero rows cannot establish position or team-side coverage', () => {
  const match = game();
  const anonymous = { ...player(match, 'KC', ''), player_id: '' };
  const missingPosition = records(match).filter(row => !(row.team === 'KC' && row.position === 'TE'));
  const partial = parse([match], [...missingPosition, anonymous]);
  assert.equal(metric(partial), undefined);
  assert.equal(metric(partial, 'DEN', 'QB', 'passingYards')?.value, 0);
  const missingSide = records(match).filter(row => row.team !== 'KC');
  assert.equal(parse([match], [...missingSide, anonymous]).rows.length, 0);
});

test('NFLverse anonymous zero rows still require the exact game/team/opponent/week join', () => {
  const match = game();
  const anonymous = { ...player(match, 'KC', ''), player_id: '' };
  for (const patch of [{ team: 'BAL' }, { opponent_team: 'BAL' }, { week: '11' }]) {
    assert.equal(parse([match], [...records(match), { ...anonymous, ...patch }]).rows.length, 0);
  }
});

test('NFLverse missing required raw columns cannot masquerade as a complete zero dataset', () => {
  const match = game();
  const result = parseNflversePositionStats(
    csv(PLAYER_HEADERS.filter(header => header !== 'receiving_yards'), records(match)),
    csv(SCHEDULE_HEADERS, [match]),
    { season: 2026, now: NOW }
  );
  assert.equal(result.rows.length, 0);
});

test('NFLverse schedule dates must belong to the stated regular season', () => {
  const valid = game();
  for (const date of ['2025-11-22', '2026-07-31']) {
    const invalid = game(11, 'BAL', 'DEN', date);
    assert.equal(parse([valid, invalid]).rows.length, 0);
  }
});

const releaseAsset = 'https://release-assets.githubusercontent.com/github-production-release-asset/123/fixture?sig=public-fixture';
const validPlayerGzip = () => gzipSync(csv(PLAYER_HEADERS, records(game())));
const validSchedule = () => csv(SCHEDULE_HEADERS, [game()]);
const downloadFixture = async (url, options) => {
  assert.equal(options.redirect, 'manual');
  if (url === NFLVERSE_GAMES_URL) return new Response(validSchedule());
  if (url === nflversePlayerStatsUrl(2026)) return new Response(validPlayerGzip());
  throw new Error('Unexpected source URL');
};

test('NFLverse bulk reader follows only the fixed GitHub release asset hop', async () => {
  const visited = [];
  const result = await collectNflversePositionStats({ now: () => NOW, fetchImpl: async (url, options) => {
    visited.push(url);
    assert.equal(options.redirect, 'manual');
    if (url === nflversePlayerStatsUrl(2026)) return new Response(null, { status: 302, headers: { location: releaseAsset } });
    if (url === releaseAsset) return new Response(validPlayerGzip());
    return downloadFixture(url, options);
  } });
  assert.equal(metric(result)?.sampleSize, 1);
  assert.deepEqual(new Set(visited), new Set([nflversePlayerStatsUrl(2026), NFLVERSE_GAMES_URL, releaseAsset]));
  assert.equal(result.source.url, nflversePlayerStatsUrl(2026), 'temporary signed URLs are never serialized as provenance');
});

test('NFLverse bulk reader rejects foreign hosts, credentials, ports, unsafe paths, and a second hop', async () => {
  for (const location of [
    'https://example.test/github-production-release-asset/123/file',
    'http://release-assets.githubusercontent.com/github-production-release-asset/123/file',
    'https://user:secret@release-assets.githubusercontent.com/github-production-release-asset/123/file',
    'https://release-assets.githubusercontent.com:444/github-production-release-asset/123/file',
    'https://release-assets.githubusercontent.com/unrelated/file',
    releaseAsset
  ]) {
    const visited = [];
    const result = await collectNflversePositionStats({ now: () => NOW, fetchImpl: async (url, options) => {
      visited.push(url);
      if (url === NFLVERSE_GAMES_URL) return downloadFixture(url, options);
      return new Response(null, { status: 302, headers: { location } });
    } });
    assert.equal(result.rows.length, 0);
    assert.equal(result.source.reason, 'NFLVERSE_REDIRECT_NOT_ALLOWED');
    assert.ok(visited.every(url => [NFLVERSE_GAMES_URL, nflversePlayerStatsUrl(2026), releaseAsset].includes(url)), 'an unapproved destination must never receive a request');
  }
});

test('NFLverse schedule downloads cannot redirect even to a GitHub release host', async () => {
  const result = await collectNflversePositionStats({ now: () => NOW, fetchImpl: async (url, options) =>
    url === NFLVERSE_GAMES_URL
      ? new Response(null, { status: 302, headers: { location: releaseAsset } })
      : downloadFixture(url, options)
  });
  assert.equal(result.source.reason, 'NFLVERSE_REDIRECT_NOT_ALLOWED');
  assert.equal(result.rows.length, 0);
});

test('NFLverse enforces streamed compressed and schedule byte limits without Content-Length', async () => {
  for (const [oversizedUrl, bytes] of [[nflversePlayerStatsUrl(2026), 2 * 1024 * 1024 + 1], [NFLVERSE_GAMES_URL, 5 * 1024 * 1024 + 1]]) {
    const result = await collectNflversePositionStats({ now: () => NOW, fetchImpl: async (url, options) =>
      url === oversizedUrl ? new Response(new Uint8Array(bytes)) : downloadFixture(url, options)
    });
    assert.equal(result.rows.length, 0);
    assert.equal(result.source.reason, 'NFLVERSE_PAYLOAD_TOO_LARGE');
  }
});

test('NFLverse gzip expansion has a separate hard limit', async () => {
  const compressed = gzipSync(Buffer.alloc(12 * 1024 * 1024 + 1, 'x'));
  assert.ok(compressed.byteLength < 2 * 1024 * 1024, 'fixture passes the compressed-byte limit');
  const result = await collectNflversePositionStats({ now: () => NOW, fetchImpl: async (url, options) =>
    url === nflversePlayerStatsUrl(2026) ? new Response(compressed) : downloadFixture(url, options)
  });
  assert.equal(result.rows.length, 0);
  assert.equal(result.source.reason, 'NFLVERSE_EXPANDED_PAYLOAD_TOO_LARGE');
});

test('NFLverse download deadline aborts a pending request and sanitizes the failure', async () => {
  const result = await collectNflversePositionStats({ now: () => NOW, timeoutMs: 10, fetchImpl: async (url, options) => {
    if (url === NFLVERSE_GAMES_URL) return downloadFixture(url, options);
    return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('private transport details')), { once: true });
    });
  } });
  assert.equal(result.rows.length, 0);
  assert.equal(result.source.reason, 'NFLVERSE_TIMEOUT');
  assert.ok(!JSON.stringify(result).includes('private transport details'));
});

test('NFLverse February requests retain the prior NFL season', async () => {
  const requested = [];
  const result = await collectNflversePositionStats({ now: () => Date.parse('2027-02-10T12:00:00Z'), fetchImpl: async (url, options) => {
    requested.push(url);
    return downloadFixture(url, options);
  } });
  assert.ok(requested.includes(nflversePlayerStatsUrl(2026)));
  assert.equal(result.source.season, '2026');
  assert.equal(metric(result)?.sampleSize, 1);
});
