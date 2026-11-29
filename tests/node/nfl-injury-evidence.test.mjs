import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadNflData } from '../../sharp-service/lib/nfl-model.js';
import { loadNflPlayerData, projectPlayerOpportunity } from '../../sharp-service/lib/nfl-player-props.js';
import { parseNflInjuryCsv, nflInjuryEvidence, loadNflInjuryData } from '../../sharp-service/lib/nfl-injury-evidence.js';

const originalFetch = globalThis.fetch;
const now = Date.parse('2026-11-29T14:00:00Z');
const header = 'season,season_type,game_type,team,week,gsis_id,position,full_name,first_name,last_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status';
const injuryCsv = [header,
  '2026,REG,REG,GB,12,00-0039999,WR,Example Receiver,Example,Receiver,Ankle,,Questionable,Ankle,,Limited Participation in Practice',
  '2026,REG,REG,ATL,12,00-0039998,QB,Example Quarterback,Example,Quarterback,,,,Knee,,Full Participation in Practice'
].join('\n');

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.__edgeLabNflDataCache = new Map();
  globalThis.__edgeLabNflInjuryDataCache = new Map();
  globalThis.__edgeLabNflPlayerCache = new Map();
});

const asOf = '2026-11-29T14:00:00Z';
const startsAt = '2026-11-29T18:00:00Z';
const targetGame = { game_id: '2026_12_ATL_GB', season: '2026', game_type: 'REG', week: '12', gameday: '2026-11-29', away_team: 'ATL', home_team: 'GB' };
const parsed = csv => parseNflInjuryCsv(csv, { season: 2026, fetchedAt: asOf, sourceUpdatedAt: '2026-11-29T07:01:05Z' });
const context = data => ({ data, schedule: [targetGame], season: 2026, homeTeam: 'GB', awayTeam: 'ATL', startsAt, asOf });

test('injury CSV rejects identity, schema and conflicting-report failures', () => {
  for (const [label, csv, reason] of [
    ['wrong season', injuryCsv.replaceAll('2026,', '2025,'), 'INJURY_ROW_IDENTITY_INVALID'],
    ['unknown team', injuryCsv.replace(',GB,', ',XYZ,'), 'INJURY_ROW_IDENTITY_INVALID'],
    ['invalid player id', injuryCsv.replace('00-0039999', 'same-name'), 'INJURY_ROW_IDENTITY_INVALID'],
    ['regular season week outside range', injuryCsv.replace(',GB,12,', ',GB,19,'), 'INJURY_ROW_IDENTITY_INVALID'],
    ['conflicting season types', injuryCsv.replace('2026,REG,REG,GB', '2026,POST,REG,GB'), 'INJURY_ROW_IDENTITY_INVALID'],
    ['duplicate header', injuryCsv.replace('first_name', 'full_name'), 'INJURY_CSV_HEADERS_INVALID'],
    ['missing cell', injuryCsv.replace('Limited Participation in Practice', '').replace(/,\n/, '\n'), 'INJURY_CSV_ROW_INVALID'],
    ['unclosed quoted name', injuryCsv.replace('Example Receiver', '"Example Receiver'), 'INJURY_CSV_QUOTE_INVALID'],
    ['unrecognized status', injuryCsv.replace('Questionable', 'Confirmed Active'), 'INJURY_DESIGNATION_INVALID'],
    ['conflicting duplicate', injuryCsv + '\n' + injuryCsv.split('\n')[1].replace('Questionable', 'Out'), 'INJURY_PLAYER_REPORT_CONFLICT']
  ]) {
    const report = parsed(csv);
    assert.equal(report.status, 'UNAVAILABLE', label);
    assert.equal(report.reason, reason, label);
    assert.deepEqual(report.rows, [], label);
  }
});

test('quoted CSV names and identical duplicate observations are preserved without duplicate players', () => {
  const row = injuryCsv.split('\n')[1].replace('Example Receiver', '"Receiver, Example"');
  const report = parsed(header + '\n' + row + '\n' + row);
  assert.equal(report.status, 'AVAILABLE');
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].playerName, 'Receiver, Example');
});

test('a practice report with no game designation never confirms availability or final inactives', () => {
  const evidence = nflInjuryEvidence({ ...context(parsed(injuryCsv)), playerId: '00-0039998', team: 'ATL' });
  assert.equal(evidence.status, 'REPORT_OBSERVED');
  assert.equal(evidence.reportStatus, null);
  assert.equal(evidence.practiceStatus, 'Full Participation in Practice');
  assert.equal(evidence.publicationTimeKnown, false);
  assert.equal(evidence.participationConfirmed, false);
  assert.equal(evidence.healthyConfirmed, false);
  assert.equal(evidence.finalInactivesVerified, false);
});

test('matching uses the exact player id, team and target week rather than a name or a previous report', () => {
  const report = parsed(injuryCsv);
  const evidence = nflInjuryEvidence({ ...context(report), playerId: '00-0039999', team: 'GB' });
  assert.equal(evidence.reportStatus, 'Questionable');
  for (const args of [
    { playerId: '00-0039997', team: 'GB' },
    { playerId: '00-0039999', team: 'ATL' },
    { playerId: '00-0039999', team: 'GB', schedule: [{ ...targetGame, week: '13', game_id: '2026_13_ATL_GB' }] }
  ]) {
    const missing = nflInjuryEvidence({ ...context(report), ...args });
    assert.equal(missing.status, 'NO_MATCHING_REPORT');
    assert.equal(missing.healthyConfirmed, false);
    assert.deepEqual(missing.reports, []);
  }
});

test('post-cutoff, stale and ambiguous game evidence cannot be promoted to current injury evidence', () => {
  const report = parsed(injuryCsv);
  for (const [overrides, reason] of [
    [{ asOf: '2026-11-29T13:59:59Z' }, 'INJURY_NOT_OBSERVED_BEFORE_CUTOFF'],
    [{ asOf: '2026-11-29T14:31:00Z' }, 'INJURY_RECEIPT_STALE'],
    [{ asOf: startsAt }, 'INJURY_PREGAME_CUTOFF_INVALID'],
    [{ schedule: [targetGame, targetGame] }, 'INJURY_GAME_IDENTITY_UNVERIFIED'],
    [{ schedule: [{ ...targetGame, game_id: 'wrong-game' }] }, 'INJURY_GAME_IDENTITY_UNVERIFIED'],
    [{ season: 2025 }, 'INJURY_GAME_IDENTITY_UNVERIFIED'],
    [{ data: { ...report, sourceUpdatedAt: '2026-11-25T07:00:00Z' } }, 'INJURY_SOURCE_STALE']
  ]) {
    const result = nflInjuryEvidence({ ...context(report), ...overrides });
    assert.equal(result.status, 'UNAVAILABLE');
    assert.equal(result.reason, reason);
    assert.deepEqual(result.reports, []);
  }
});

test('source failures and malformed content remain explicit and never reuse an expired success', async t => {
  t.mock.method(Date, 'now', () => now);
  globalThis.fetch = async () => new Response('denied', { status: 403 });
  const failed = await loadNflInjuryData(2026);
  assert.equal(failed.status, 'UNAVAILABLE');
  assert.equal(failed.reason, 'INJURY_SOURCE_HTTP_403');
  globalThis.__edgeLabNflInjuryDataCache = new Map([[2026, { at: now - 16 * 60 * 1000, result: parsed(injuryCsv) }]]);
  globalThis.fetch = async () => new Response('<html>challenge</html>');
  const stale = await loadNflInjuryData(2026);
  assert.equal(stale.status, 'UNAVAILABLE');
  assert.deepEqual(stale.rows, []);
});

test('player data loader reports the same current injury feed without a numeric adjustment', async t => {
  t.mock.method(Date, 'now', () => now);
  globalThis.fetch = async input => String(input).includes('/injuries/')
    ? new Response(injuryCsv)
    : new Response('season,week,team,player_id\n2026,11,GB,00-0039999\n');
  const result = await loadNflPlayerData(2026);
  assert.equal(result.sourceHealth.injuries.status, 'AVAILABLE');
  assert.equal(result.injuryData.rows.length, 2);
  assert.equal(result.sourceHealth.injuries.adjustmentApplied, false);
});

test('player projections expose matched injury evidence while retaining unchanged statistical estimates', () => {
  const history = [1, 2, 3, 4].map(week => ({ game_id: `2026_${String(week).padStart(2, '0')}_CHI_GB`, season: '2026', game_type: 'REG', week: String(week), gameday: `2026-10-${String(week * 7).padStart(2, '0')}`, away_team: 'CHI', home_team: 'GB' }));
  const input = {
    playerName: 'Example Receiver', event: { eventID: 'fixture', startsAt, matchup: { home: { name: 'Green Bay Packers', short: 'GB' }, away: { name: 'Atlanta Falcons', short: 'ATL' } }, markets: {} },
    schedule: [...history, targetGame], season: 2026,
    playerStats: history.map(g => ({ season: '2026', season_type: 'REG', week: g.week, game_id: g.game_id, recent_team: 'GB', player_id: '00-0039999', player_display_name: 'Example Receiver', position: 'WR', attempts: '0', passing_yards: '0', carries: '0', rushing_yards: '0', targets: '7', receptions: '5', receiving_yards: '68' })),
    snapCounts: [], ngs: { passing: [], receiving: [], rushing: [] }, depthCharts: [], asOf
  };
  const baseline = projectPlayerOpportunity(input);
  const result = projectPlayerOpportunity({ ...input, injuryData: parsed(injuryCsv) });
  assert.equal(result.featureAvailability.injuries.reportStatus, 'Questionable');
  assert.equal(result.featureAvailability.injuries.status, 'REPORT_OBSERVED');
  assert.equal(result.featureAvailability.injuries.participationConfirmed, false);
  assert.equal(result.featureAvailability.injuries.adjustmentApplied, false);
  assert.deepEqual(result.projections, baseline.projections);
  assert.deepEqual(result.environment, baseline.environment);
});

test('current NFL injury reports replace the obsolete unavailable-through-2024 source status', async t => {
  t.mock.method(Date, 'now', () => now);
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.endsWith('/injuries/injuries_2026.csv')) return new Response(injuryCsv, { headers: { 'content-type': 'text/csv', 'last-modified': 'Sun, 29 Nov 2026 07:01:05 GMT' } });
    if (url.includes('/games.csv')) return new Response('game_id,season,game_type,week,gameday,away_team,home_team\n2026_12_ATL_GB,2026,REG,12,2026-11-29,ATL,GB\n');
    if (url.includes('/stats_team/')) return new Response('season,week,team\n2026,11,GB\n');
    if (url.includes('/depth_charts/')) return new Response('dt,team,player_name,pos_abb,pos_rank\n2026-11-29T07:00:00Z,GB,Example Quarterback,QB,1\n');
    return new Response('', { status: 404 });
  };

  const result = await loadNflData(2026);
  assert.equal(result.sourceHealth.injuries.status, 'AVAILABLE');
  assert.equal(result.sourceHealth.injuries.latestWeek, 12);
  assert.equal(result.sourceHealth.injuries.adjustmentApplied, false);
  assert.equal(result.injuryData.rows.length, 2);
  assert.equal(result.injuryData.rows[0].reportStatus, 'Questionable');
  assert.equal(result.injuryData.rows[1].reportStatus, null);
  assert.equal(result.injuryData.participationConfirmed, false);
});
