import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicRosterService, parseEspnRoster, resolvePublicRosterTeam, ROSTER_CACHE_MS, ROSTER_FAILURE_CACHE_MS, PUBLIC_ROSTER_CONTRACT } from '../../sharp-service/lib/public-rosters.js';
import handler from '../../sharp-service/handlers/public-matchups.js';

const NOW = Date.parse('2026-11-28T20:00:00Z');
const team = resolvePublicRosterTeam('NBA', 'WASHINGTON_WIZARDS_NBA');
const nflTeam = resolvePublicRosterTeam('NFL', 'DENVER_BRONCOS_NFL');
const athlete = (id = '123', position = 'F', name = 'Fixture Player') => ({ id, fullName: name, displayName: name, position: { abbreviation: position }, privateField: 'not-for-display' });
const fixture = (target = team, now = NOW) => ({
  status: 'success', timestamp: new Date(now).toISOString(), team: { id: target.espnTeamId, displayName: target.teamName },
  season: { year: target.sport === 'NBA' ? 2027 : 2026, displayName: target.sport === 'NBA' ? '2026-27' : '2026', type: 2 },
  athletes: target.sport === 'NBA' ? [athlete()] : [{ position: 'Offense', items: [athlete('456', 'QB')] }],
  credentials: 'not-for-display'
});
const response = body => Response.json(body);
const parse = (body, target = team, now = NOW) => parseEspnRoster(body, { team: target, now });

test('roster requests resolve only an unambiguous sport-scoped registered team', () => {
  assert.equal(team.espnTeamId, '27');assert.equal(nflTeam.espnTeamId, '7');
  assert.deepEqual(resolvePublicRosterTeam('nba', 'Washington Wizards'), team);
  assert.deepEqual(resolvePublicRosterTeam('NBA', 'WSH'), team);
  assert.equal(resolvePublicRosterTeam('NBA', 'LOS_ANGELES_CLIPPERS_NBA').teamName, 'Los Angeles Clippers');
  for (const value of ['', 'LA', 'http://127.0.0.1', '../../27', '27', ['Washington Wizards'], 'Washington\nWizards', 'DENVER_BRONCOS_NFL', 'x'.repeat(161)]) assert.equal(resolvePublicRosterTeam('NBA', value), null, String(value));
  assert.equal(resolvePublicRosterTeam('NHL', 'Boston Bruins'), null);
});

test('roster parser exposes literal supported positions and bounded public fields only', () => {
  const data = fixture();data.athletes = ['G', 'F', 'C', 'PG', 'SG', 'SF', 'PF', 'F-C', 'unknown'].map((position, index) => athlete(String(index + 1), position));
  const result = parse(data);
  assert.deepEqual(result.players.map(row => row.position), ['G', 'F', 'C', 'PG', 'SG', 'SF', 'PF']);
  assert.equal(result.season, '2026-27');assert.equal(result.sourceUpdatedAt, new Date(NOW).toISOString());
  assert.ok(result.players.every(row => Object.keys(row).join(',') === 'espnPlayerID,name,displayName,position'));
  assert.ok(!JSON.stringify(result).includes('not-for-display'));
  const nfl = fixture(nflTeam);nfl.athletes = [{ items: ['QB', 'RB', 'WR', 'TE', 'FB', 'CB'].map((position, i) => athlete(String(i + 1), position)) }];
  assert.deepEqual(parse(nfl, nflTeam).players.map(row => row.position), ['QB', 'RB', 'WR', 'TE', 'FB']);
});

test('wrong team, ambiguous team metadata, season or source time is rejected', () => {
  for (const change of [
    data => { data.team.id = '7'; }, data => { data.team.displayName = 'Denver Nuggets'; },
    data => { data.season.year = 2026; }, data => { data.season.displayName = '2025-26'; }, data => { data.season.type = 9; },
    data => { data.timestamp = new Date(NOW + 6000).toISOString(); }, data => { data.timestamp = new Date(NOW - 24 * 3600000 - 1).toISOString(); },
    data => { data.timestamp = 'unknown'; }, data => { data.status = 'failure'; }
  ]) { const data = fixture();change(data);assert.throws(() => parse(data), /ROSTER_/); }
  const january = Date.parse('2027-01-15T20:00:00Z');assert.equal(parse(fixture(nflTeam, january), nflTeam, january).season, '2026');
});

test('duplicate source IDs cannot resolve a position, including malformed-first duplicates', () => {
  const data = fixture();data.athletes = [athlete('1', 'F'), athlete('1', 'C'), athlete('2', 'unknown'), athlete('2', 'PG'), athlete('3', 'C'), athlete('4', 'C', 'Same Name'), athlete('5', 'F', 'Same Name')];
  const result = parse(data);assert.deepEqual(result.players.map(row => row.espnPlayerID), ['3', '4', '5']);
  assert.equal(result.players.filter(row => row.name === 'Same Name').length, 2, 'distinct same-name players remain explicit so callers must reject ambiguous name matching');
  assert.throws(() => parse({ ...fixture(), athletes: [athlete(), athlete()] }), /ROSTER_NO_SUPPORTED_PLAYERS/);
});

test('malformed players are excluded and malformed or oversized roster containers are rejected', () => {
  const data = fixture();data.athletes = [null, { ...athlete(), id: '../1' }, { ...athlete(), fullName: {}, displayName: {} }, { ...athlete(), position: 'C' }, { ...athlete(), fullName: 'x'.repeat(121), displayName: '' }, athlete('99', 'C')];
  assert.deepEqual(parse(data).players.map(row => row.espnPlayerID), ['99']);
  for (const athletes of [null, {}, Array.from({ length: 251 }, (_, i) => athlete(String(i + 1)))]) assert.throws(() => parse({ ...fixture(), athletes }), /ROSTER_DATA_INVALID/);
  assert.throws(() => parse({ ...fixture(nflTeam), athletes: [athlete()] }, nflTeam), /ROSTER_DATA_INVALID/);
});

test('requests coalesce by team across aliases and refresh after one hour without changing identity', async () => {
  let clock = NOW, calls = 0, release;
  const service = createPublicRosterService({ now: () => clock, fetchImpl: async (url, options) => {
    calls++;assert.equal(url, 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/27/roster');assert.equal(options.redirect, 'error');assert.equal(options.headers.Accept, 'application/json');
    if (calls === 1) await new Promise(resolve => { release = resolve; });
    return response(fixture(team, clock));
  } });
  const first = service.get('NBA', team.teamId), second = service.get('NBA', 'Washington Wizards');
  assert.equal(calls, 1);clock += 16000;release();
  const result = await first;assert.deepEqual(await second, result);assert.equal(result.fetchedAt, new Date(clock).toISOString());
  assert.equal(result.contract, PUBLIC_ROSTER_CONTRACT);assert.equal(result.explanationOnly, true);assert.equal(result.productionWeight, 0);assert.equal(result.productionEligible, false);
  clock += ROSTER_CACHE_MS - 1;await service.get('NBA', 'WSH');assert.equal(calls, 1);
  clock++;await service.get('NBA', team.teamId);assert.equal(calls, 2);
});

test('source outages and malformed responses are cached for ten minutes without exposing exception text', async () => {
  let clock = NOW, calls = 0;
  const service = createPublicRosterService({ now: () => clock, fetchImpl: async () => { calls++;throw Error('secret transport detail'); } });
  const result = await service.get('NBA', team.teamId);assert.equal(result.status, 'UNAVAILABLE');assert.deepEqual(result.players, []);assert.equal(result.reason, 'SOURCE_FETCH_FAILED');assert.ok(!JSON.stringify(result).includes('secret'));
  await service.get('NBA', 'Washington Wizards');assert.equal(calls, 1);
  clock += ROSTER_FAILURE_CACHE_MS;await service.get('NBA', team.teamId);assert.equal(calls, 2);
  const unsupported = await service.get('NBA', 'https://evil.example');assert.equal(unsupported.status, 'UNSUPPORTED');assert.equal(calls, 2);
});

test('source fetch refuses redirect results, bad content types, bad JSON and payloads over one MB', async () => {
  const redirected = response(fixture());Object.defineProperty(redirected, 'url', { value: 'https://different.example/roster' });
  const cases = [
    [redirected, 'SOURCE_REDIRECT_NOT_ALLOWED'],
    [new Response('<html>wall</html>', { headers: { 'content-type': 'text/html' } }), 'SOURCE_CONTENT_TYPE_NOT_JSON'],
    [new Response('broken', { headers: { 'content-type': 'application/json' } }), 'SOURCE_JSON_INVALID'],
    [new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': String(1024 * 1024 + 1) } }), 'SOURCE_PAYLOAD_TOO_LARGE'],
    [new Response('x'.repeat(1024 * 1024 + 1), { headers: { 'content-type': 'application/json' } }), 'SOURCE_PAYLOAD_TOO_LARGE'],
    [new Response('{}', { status: 403 }), 'SOURCE_HTTP_403']
  ];
  for (const [reply, reason] of cases) {
    const service = createPublicRosterService({ now: () => NOW, fetchImpl: async () => reply });
    const result = await service.get('NBA', team.teamId);assert.equal(result.status, 'UNAVAILABLE');assert.equal(result.reason, reason);assert.deepEqual(result.players, []);
  }
});

test('source timeout returns a bounded cached failure', async () => {
  const service = createPublicRosterService({ now: () => NOW, timeoutMs: 5, fetchImpl: async (_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(Error('aborted')), { once: true })) });
  const result = await service.get('NBA', team.teamId);assert.equal(result.status, 'UNAVAILABLE');assert.equal(result.reason, 'SOURCE_TIMEOUT');
});

const res = () => ({ headers: {}, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.code = code;return this; }, json(body) { this.body = body;return this; } });
test('roster handler rejects unsafe, duplicate and unsupported query values before fetching', async t => {
  let calls = 0;t.mock.method(globalThis, 'fetch', async () => { calls++;throw Error('must not fetch'); });
  for (const query of [{ sport: 'NBA', roster: 'https://evil.example' }, { sport: 'NBA', roster: ['WSH', 'DEN'] }, { sport: 'NHL', roster: 'Boston Bruins' }, { sport: 'NBA', roster: '' }]) {
    const reply = res();await handler({ method: 'GET', query }, reply);assert.equal(reply.code, 400);assert.equal(reply.headers['Cache-Control'], 'no-store');
  }
  assert.equal(calls, 0);
});

test('roster handler returns the roster contract and never requests matchup tables', async t => {
  const requested = [];t.mock.method(Date, 'now', () => NOW);
  t.mock.method(globalThis, 'fetch', async url => { requested.push(url);return response(fixture()); });
  const reply = res();await handler({ method: 'GET', query: { sport: 'NBA', roster: team.teamId } }, reply);
  assert.equal(reply.code, 200);assert.equal(reply.body.contract, PUBLIC_ROSTER_CONTRACT);assert.equal(reply.body.status, 'AVAILABLE');assert.equal(reply.body.players[0].position, 'F');
  assert.deepEqual(requested, ['https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/27/roster']);assert.match(reply.headers['Cache-Control'], /s-maxage=3600/);
});
