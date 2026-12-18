import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { TEAM_REGISTRY } from '../../sharp-service/team-registry.js';
import {
  createPublicMatchupService, buildNbaDvpCrosscheck, parseFantasyProsNba, parseNbaHouse, parseFootballDb, parseEspnStandings,
  PUBLIC_MATCHUP_SOURCES, MATCHUP_CACHE_MS, MATCHUP_FAILURE_CACHE_MS
} from '../../sharp-service/lib/public-matchups.js';
import handler from '../../sharp-service/handlers/public-matchups.js';
import { NFLVERSE_GAMES_URL, nflversePlayerStatsUrl } from '../../sharp-service/lib/public-nflverse-matchups.js';

// Small synthetic parser fixtures. These values never ship as live evidence.
const nbaTeams = TEAM_REGISTRY.filter(team => team.sport === 'NBA');
const positions = ['PG', 'SG', 'SF', 'PF', 'C'];
const fpRow = (team, position, value = 5, window = 'GC-0') => `<tr class="${window} ${position}"><td><span>${team.abbreviation}</span>${team.name}</td><td>18</td>${[value, 7, 3, 2, 1, 1, 2, 40].map(number => `<td><b>${number}</b></td>`).join('')}</tr>`;
const fpPage = rows => `<h1>FanDuel NBA Defense Vs. Position | 2026-2027</h1><select><option value="GC-0">2026</option><option value="GC-7">Last 7</option></select><table id="data-table"><thead><tr>${['Team', 'GP', 'PTS', 'REB', 'AST', '3PM', 'STL', 'BLK', 'TO', 'FD PTS'].map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
const fpComplete = () => fpPage(nbaTeams.flatMap((team, index) => positions.map(position => fpRow(team, position, index + 1))).join(''));
const housePage = ({ label = 'Assists', stat = 'AST', team = 'DEN' } = {}) => `<h1>Defense vs position</h1><p>${label} allowed per game to each position, season 2026-27 (17–20 games a team).</p><table class="table dvp-table"><thead><tr><th>Team</th>${positions.map(position => `<th>vs ${position}</th>`).join('')}</tr></thead><tbody><tr data-team="${team}"><td>Denver Nuggets</td>${positions.map(() => '<td data-v="5.35"><strong>5.4</strong><span>#1</span></td>').join('')}</tr></tbody></table>`;
const nflPage = ({ games = '10', average = '70.2', cutoff = true, rows = null } = {}) => `${cutoff ? '<p>Stats are complete through <b>Week 11</b> of the <b>2026 NFL regular season</b>.</p>' : ''}<table><thead><tr><th></th><th colspan="6">Season Totals vs. TE</th><th colspan="5">Game Averages vs. TE</th></tr><tr><th>Team</th><th>Gms</th><th>Rec</th><th>Yds</th><th>TD</th><th>Tar</th><th>Pts</th><th>Rec</th><th>Yds</th><th>TD</th><th>Tar</th><th>Pts</th></tr></thead><tbody>${rows ?? `<tr><td><a><span class="d-none d-xl-inline">Denver Broncos</span><span class="d-inline d-xl-none">DEN</span></a> vs. TE</td><td>${games}</td><td>67</td><td>702</td><td>8</td><td>93</td><td>106</td><td>6.7</td><td>${average}</td><td>0.8</td><td>9.3</td><td>10.6</td></tr>`}</tbody></table>`;
const htmlResponse = (html, status = 200, headers = {}) => new Response(html, { status, headers: { 'content-type': 'text/html; charset=UTF-8', ...headers } });
const jsonResponse = payload => new Response(JSON.stringify(payload), { headers: { 'content-type': 'application/json' } });
function nflverseFixture() {
  const columns = ['player_id', 'position', 'season', 'week', 'season_type', 'team', 'opponent_team', 'game_id', 'passing_yards', 'passing_tds', 'passing_interceptions', 'carries', 'rushing_yards', 'rushing_tds', 'receptions', 'receiving_yards', 'receiving_tds', 'targets'];
  const records = ['ATL', 'BAL'].flatMap(team => ['QB', 'RB', 'WR', 'TE'].map(position => [team + position, position, 2026, 1, 'REG', team, team === 'ATL' ? 'BAL' : 'ATL', '2026_01_ATL_BAL', 200, 1, 0, 10, 100, 1, 5, 40, 1, 7].join(',')));
  return { players: columns.join(',') + '\n' + records.join('\n'), schedule: 'game_id,season,game_type,week,gameday,gametime,away_team,home_team,away_score,home_score,result\n2026_01_ATL_BAL,2026,REG,1,2026-09-10,20:20,ATL,BAL,14,21,7\n' };
}
const espnFixture = (sport, { count, rootYear, standingsYear } = {}) => {
  const seasonYear = standingsYear ?? (['NBA', 'NHL'].includes(sport) ? 2027 : 2026);
  const season = ['NBA', 'NHL'].includes(sport) ? `${seasonYear - 1}-${String(seasonYear).slice(2)}` : String(seasonYear);
  const teams = TEAM_REGISTRY.filter(team => team.sport === (sport === 'CFB' ? 'NCAAF' : sport)).slice(0, count ?? (sport === 'CFB' ? 2 : undefined));
  return { uid: `s:1~l:${{ NBA: 46, NFL: 28, NHL: 90, MLB: 10, CFB: 23 }[sport]}~g:1`, name: sport === 'CFB' ? 'FBS' : sport, season: { year: rootYear ?? seasonYear }, children: [{ standings: {
    name: 'overall', season: seasonYear, seasonType: 2, seasonDisplayName: season,
    entries: teams.map((team, index) => ({ team: { id: team.espnTeamId, displayName: team.name }, stats: [
      { name: 'overall', type: 'total', summary: '6-4' },
      { name: 'wins', type: 'wins', value: 6 }, { name: 'losses', type: 'losses', value: 4 },
      { name: 'pointsAgainst', type: 'pointsagainst', displayName: sport === 'NHL' ? 'Goals Against' : sport === 'MLB' ? 'Runs Allowed' : 'Points Against', value: (20 + index) * 10 },
      ...(['NHL', 'MLB'].includes(sport) ? [{ name: 'gamesPlayed', type: 'gamesplayed', displayName: 'Games Played', value: 10 }] : []),
      ...(['NBA', 'MLB'].includes(sport) ? [{ name: 'avgPointsAgainst', type: 'avgpointsagainst', displayName: sport === 'MLB' ? 'Average Runs Allowed' : 'Opponent Points Per Game', value: 20 + index }] : [])
    ] }))
  } }] };
};


test('NBA DvP cross-check compares only complete same-season rank ordering and never emits a betting verdict', () => {
  const primary = nbaTeams.map((team, index) => ({ teamId: team.abbreviation, position: 'PG', metric: 'points', season: '2026-27', value: index + 1 }));
  const secondary = nbaTeams.map((team, index) => ({ teamId: team.abbreviation, position: 'PG', metric: 'points', season: '2026-27', value: 30 - index }));
  const results = [{ source: { name: 'FantasyPros' }, rows: primary }, { source: { name: 'NBA House' }, rows: secondary }];
  const comparison = buildNbaDvpCrosscheck(results).comparisons.find(row => row.position === 'PG' && row.metric === 'points');
  assert.equal(comparison.status, 'CUTOFF_UNVERIFIED');
  assert.equal(comparison.cutoffStatus, 'UNVERIFIED');
  assert.equal(comparison.teamCount, 30);
  assert.equal(comparison.maxAbsoluteRankDifference, 29);
  assert.match(comparison.interpretation, /cannot set a betting direction/);
  const matchedCutoffs = [
    { source: { name: 'FantasyPros' }, rows: primary.map(row => ({ ...row, cutoff: '2026-12-17' })) },
    { source: { name: 'NBA House' }, rows: secondary.map(row => ({ ...row, cutoff: '2026-12-17' })) }
  ];
  const aligned = buildNbaDvpCrosscheck(matchedCutoffs).comparisons.find(row => row.position === 'PG' && row.metric === 'points');
  assert.equal(aligned.status, 'COMPARABLE_RANKS_NO_VERDICT');
  assert.equal(aligned.cutoffStatus, 'MATCHED');
  const mismatchedCutoffs = [{ source: { name: 'FantasyPros' }, rows: primary.map(row => ({ ...row, cutoff: '2026-12-17' })) }, { source: { name: 'NBA House' }, rows: secondary.map(row => ({ ...row, cutoff: '2026-12-16' })) }];
  assert.equal(buildNbaDvpCrosscheck(mismatchedCutoffs).comparisons.find(row => row.position === 'PG' && row.metric === 'points').status, 'CUTOFF_MISMATCH');
  assert.equal(buildNbaDvpCrosscheck([{ source: { name: 'FantasyPros' }, rows: primary.slice(0, 29) }, results[1]]).comparisons.find(row => row.position === 'PG' && row.metric === 'points').status, 'INCOMPLETE_COVERAGE');
  const wrongSeason = secondary.map(row => ({ ...row, season: '2025-26' }));
  assert.equal(buildNbaDvpCrosscheck([results[0], { source: { name: 'NBA House' }, rows: wrongSeason }]).comparisons.find(row => row.position === 'PG' && row.metric === 'points').status, 'SEASON_MISMATCH');
});
test('FantasyPros identifies position and season from explicit labels, never row order or ALL', () => {
  const team = nbaTeams[0];
  const html = fpPage([
    fpRow(team, 'ALL', 222), fpRow(team, 'TM', 999), fpRow(team, 'C', 123, 'GC-7'),
    fpRow(team, 'PF', 12), fpRow(team, 'C', 21), fpRow(team, 'PG', 18),
    fpRow(team, '', 777), fpRow(team, 'SG SF', 666), fpRow(team, 'SF', 555, 'GC-0 GC-7')
  ].join(''));
  const { rows } = parseFantasyProsNba(html);
  assert.equal(rows.length, 21);
  assert.deepEqual(rows.filter(row => row.metric === 'points').map(row => [row.position, row.value]), [['PF', 12], ['C', 21], ['PG', 18]]);
  assert.ok(rows.every(row => row.classification === 'POSITION_ALLOWED' && row.windowLabel === '2026-27 season'));
  assert.ok(rows.every(row => row.unit === 'provider_average' && row.unitLabel.includes('denominator not stated')));
  assert.ok(rows.every(row => row.cutoff === null && row.rank === null && row.leagueAverage === null));
  assert.ok(rows.every(row => !row.metric.includes('fantasy')));
});

test('FantasyPros requires exact source columns and season window; malformed and duplicate facts are withheld', () => {
  const html = fpPage(fpRow(nbaTeams[0], 'C'));
  assert.equal(parseFantasyProsNba(html.replace('<th>REB</th>', '<th>FG%</th>')).rows.length, 0);
  assert.equal(parseFantasyProsNba(html.replace('value="GC-0">2026', 'value="GC-0">2025')).rows.length, 0);
  assert.equal(parseFantasyProsNba(html.replace('<td>18</td>', '<td>—</td>')).rows.length, 0);
  assert.equal(parseFantasyProsNba(fpPage(fpRow(nbaTeams[0], 'C') + fpRow(nbaTeams[0], 'C', 99))).rows.length, 0);
  const partial = parseFantasyProsNba(html.replace('<b>5</b>', '<b>N/A</b>'));
  assert.equal(partial.rows.length, 6);
  assert.ok(partial.rows.every(row => row.metric !== 'points'));
});

test('stat-specific rank and league average require all 30 teams in the same position group', () => {
  const complete = parseFantasyProsNba(fpComplete());
  assert.equal(complete.rows.length, 1050);
  const first = complete.rows.find(row => row.teamAbbreviation === nbaTeams[0].abbreviation && row.position === 'C' && row.metric === 'points');
  assert.equal(first.rank, 30);
  assert.equal(first.rankOutOf, 30);
  assert.equal(first.rankDirection, 'MOST_ALLOWED_FIRST');
  assert.equal(first.leagueAverage, 15.5);
  const tied = complete.rows.filter(row => row.position === 'C' && row.metric === 'rebounds');
  assert.ok(tied.every(row => row.rank === 1));
  const incomplete = parseFantasyProsNba(fpPage(nbaTeams.slice(0, 29).map(team => fpRow(team, 'C')).join('')));
  assert.ok(incomplete.rows.every(row => row.rank === null && row.leagueAverage === null));
});

test('NBA House verifies statistic, per-game unit and explicit position headers', () => {
  const { rows } = parseNbaHouse(housePage(), 'AST');
  assert.equal(rows.length, 5);
  assert.equal(rows[4].position, 'C');
  assert.equal(rows[4].value, 5.35);
  assert.equal(rows[4].unit, 'per_game');
  assert.equal(rows[4].sampleSize, null);
  assert.equal(rows[4].cutoff, null);
  assert.equal(parseNbaHouse(housePage(), 'REB').rows.length, 0);
  assert.equal(parseNbaHouse(housePage().replace('per game', 'per 48 minutes'), 'AST').rows.length, 0);
  assert.equal(parseNbaHouse(housePage().replace('vs PG', 'Position 1'), 'AST').rows.length, 0);
  assert.equal(parseNbaHouse(housePage({ team: 'LA' }), 'AST').rows.length, 0);
  assert.equal(parseNbaHouse(housePage({ label: 'Threes' }), '3PM').rows[0].metric, 'threesMade');
});

test('FootballDB separates raw game averages from season totals and fantasy points and retains cutoff', () => {
  const { rows, source } = parseFootballDb(nflPage(), 'TE');
  assert.equal(rows.length, 4);
  const yards = rows.find(row => row.metric === 'receivingYards');
  assert.equal(yards.value, 70.2);
  assert.equal(yards.unit, 'per_game');
  assert.equal(yards.sampleSize, 10);
  assert.equal(yards.cutoff, '2026 regular season through Week 11');
  assert.equal(source.cutoff, yards.cutoff);
  assert.equal(yards.teamId, 'DENVER_BRONCOS_NFL');
  assert.ok(rows.every(row => row.metric !== 'points'));
  assert.equal(parseFootballDb(nflPage({ cutoff: false }), 'TE').rows.length, 0);
  assert.equal(parseFootballDb(nflPage(), 'WR').rows.length, 0);
  assert.equal(parseFootballDb(nflPage().replace('Game Averages', 'Season Averages'), 'TE').rows.length, 0);
  assert.equal(parseFootballDb(nflPage().replace('colspan="5"', 'colspan="4"'), 'TE').rows.length, 0);
  assert.equal(parseFootballDb(nflPage({ games: '0' }), 'TE').rows.length, 0);
  assert.ok(parseFootballDb(nflPage({ average: '702' }), 'TE').rows.every(row => row.metric !== 'receivingYards'));
});

test('NFL uses two structured bulk sources plus team standings, shares the collection, and never requests HTML when primary data is verified', async () => {
  const fixture = nflverseFixture(), calls = [], now = () => Date.parse('2026-11-28T12:00:00Z');
  const service = createPublicMatchupService({ now, fetchImpl: async url => {
    calls.push(url);
    if (url === nflversePlayerStatsUrl(2026)) return new Response(gzipSync(fixture.players));
    if (url === NFLVERSE_GAMES_URL) return new Response(fixture.schedule);
    assert.equal(url, PUBLIC_MATCHUP_SOURCES.espnStandings.NFL, 'No HTML publisher request follows a verified structured dataset');
    return jsonResponse(espnFixture('NFL'));
  } });
  const [a, b] = await Promise.all([service.get('NFL'), service.get('NFL')]);
  assert.equal(a, b);
  assert.equal(calls.length, 3);
  assert.equal(a.coverage.teamCoverage.teamCount, 32);
  assert.equal(a.coverage.positionCoverage.teamCount, 2);
  const positionRows = a.rows.filter(row => row.classification === 'POSITION_ALLOWED');
  assert.equal(positionRows.length, 42);
  assert.ok(positionRows.every(row => row.sampleSize === 1 && row.rank === null && row.cutoff === '2026-09-10' && row.sourceName.startsWith('nflverse')));
  assert.equal(positionRows.find(row => row.position === 'RB' && row.metric === 'targets').value, 7);
  await service.get('NFL');
  assert.equal(calls.length, 3);
});

test('ESPN team allowance uses explicit overall averages or totals/GP and only ranks complete validated leagues', () => {
  for (const [sport, metric, count] of [['NBA', 'pointsAllowed', 30], ['NFL', 'pointsAllowed', 32], ['NHL', 'goalsAllowed', 32], ['MLB', 'runsAllowed', 30]]) {
    const { rows } = parseEspnStandings(espnFixture(sport), sport);
    assert.equal(rows.length, count);
    assert.equal(rows[0].classification, 'TEAM_ALLOWED');
    assert.equal(rows[0].position, 'TEAM');
    assert.equal(rows[0].metric, metric);
    assert.equal(rows[0].value, 20);
    assert.equal(rows[0].sampleSize, 10);
    assert.equal(rows[0].unit, 'per_game');
    assert.equal(rows[0].rank, count);
    assert.equal(rows[0].rankOutOf, count);
    assert.equal(rows[0].leagueAverage, 20 + (count - 1) / 2);
    assert.equal(rows[0].cutoff, null);
    const partial = parseEspnStandings(espnFixture(sport, { count: count - 1 }), sport);
    assert.ok(partial.rows.every(row => row.rank === null && row.leagueAverage === null));
  }
});

test('ESPN container season overrides future root metadata; conflicting seasons and postseason windows are withheld', () => {
  const payload = espnFixture('MLB', { rootYear: 2027, standingsYear: 2026 });
  const { rows } = parseEspnStandings(payload, 'MLB');
  assert.equal(rows[0].season, '2026');
  assert.equal(rows[0].seasonYear, 2026);
  assert.equal(rows[0].windowLabel, '2026 regular season standings');
  payload.children[0].standings.seasonType = 3;
  assert.equal(parseEspnStandings(payload, 'MLB').rows.length, 0);
  const conflict = espnFixture('MLB');
  conflict.children.push(espnFixture('MLB', { standingsYear: 2025 }).children[0]);
  assert.equal(parseEspnStandings(conflict, 'MLB').rows.length, 0);
  assert.equal(parseEspnStandings(espnFixture('NHL'), 'NBA').rows.length, 0);
});

test('ESPN rejects identity conflicts, duplicate labeled facts, unlabeled units and inconsistent denominators', () => {
  const check = mutate => { const payload = espnFixture('NBA', { count: 1 }); mutate(payload.children[0].standings.entries[0]); return parseEspnStandings(payload, 'NBA').rows; };
  assert.equal(check(entry => { entry.team.id = nbaTeams[1].espnTeamId; }).length, 0);
  assert.equal(check(entry => { entry.team.displayName = 'Unverified team'; }).length, 0);
  assert.equal(check(entry => { entry.stats.find(stat => stat.name === 'pointsAgainst').displayName = 'Points'; }).length, 0);
  assert.equal(check(entry => { entry.stats.find(stat => stat.name === 'avgPointsAgainst').value = 99; }).length, 0);
  assert.equal(check(entry => { entry.stats.push({ name: 'gamesPlayed', type: 'gamesplayed', displayName: 'Games Played', value: 11 }); }).length, 0);
  assert.equal(check(entry => { entry.stats.push({ name: 'ties', type: 'ties', value: 1 }); }).length, 0);
  assert.equal(check(entry => { entry.stats.push({ ...entry.stats.find(stat => stat.name === 'pointsAgainst') }); }).length, 0);
  assert.equal(check(entry => { entry.stats.find(stat => stat.name === 'overall').summary = 'unlabeled 10'; }).length, 0);
  const duplicate = espnFixture('NBA', { count: 1 });
  duplicate.children[0].standings.entries.push(duplicate.children[0].standings.entries[0]);
  assert.equal(parseEspnStandings(duplicate, 'NBA').rows.length, 0);
  const expanded = espnFixture('NBA');
  expanded.children[0].standings.entries.push({ team: { id: '999999', displayName: 'Unmapped expansion team' }, stats: [] });
  assert.ok(parseEspnStandings(expanded, 'NBA').rows.every(row => row.rank === null && row.leagueAverage === null));
});

test('CFB keeps FBS team identity and overall totals separate from home/conference splits, without a fabricated national rank', () => {
  const payload = espnFixture('CFB');
  payload.children[0].standings.entries[0].stats.push({ name: 'pointsAgainst', type: 'homerecord_pointsagainst', displayName: 'Points Against', value: 9999 });
  const result = parseEspnStandings(payload, 'CFB');
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].value, 20);
  assert.equal(result.rows[0].sport, 'CFB');
  assert.ok(result.rows[0].teamId.endsWith('_CFB'));
  assert.ok(result.rows.every(row => row.rank === null && row.leagueAverage === null));
  payload.name = 'FCS';
  assert.equal(parseEspnStandings(payload, 'CFB').rows.length, 0);
});

test('team-only sports use one fixed request per sport and cache aliases; as-of is a retrieval label, not a game cutoff', async () => {
  const calls = [], service = createPublicMatchupService({ fetchImpl: async url => {
    calls.push(url);
    const sport = Object.entries(PUBLIC_MATCHUP_SOURCES.espnStandings).find(([, source]) => source === url)?.[0];
    assert.ok(sport);
    return jsonResponse(espnFixture(sport));
  } });
  for (const sport of ['NHL', 'MLB', 'CFB']) {
    const [a, b] = await Promise.all([service.get(sport), service.get(sport)]);
    assert.equal(a, b);
    assert.equal(a.status, 'AVAILABLE');
    assert.equal(a.coverage.teamTotalsAvailable, true);
    assert.equal(a.coverage.positionCoverage.teamCount, 0);
    assert.deepEqual(a.coverage.positionCoverage.missing, []);
    assert.ok(a.rows.every(row => row.asOf === a.fetchedAt && row.cutoff === null));
  }
  assert.equal(calls.length, 3);
  assert.equal((await service.get('NCAAF')).sport, 'CFB');
  assert.equal(calls.length, 3);
});

test('a position-feed outage does not hide independent ESPN game evidence; coverage stays separated', async () => {
  const urls = [], service = createPublicMatchupService({ fetchImpl: async url => {
    urls.push(url);
    return url === PUBLIC_MATCHUP_SOURCES.espnStandings.NBA ? jsonResponse(espnFixture('NBA')) : htmlResponse('Unavailable', 503);
  } });
  const result = await service.get('NBA');
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.rows.length, 30);
  assert.ok(result.rows.every(row => row.classification === 'TEAM_ALLOWED'));
  assert.equal(result.coverage.teamCoverage.teamCount, 30);
  assert.deepEqual(result.coverage.teamCoverage.missing, []);
  assert.equal(result.coverage.positionCoverage.teamCount, 0);
  assert.equal(result.coverage.positionCoverage.missing.length, 35);
  assert.equal(urls.filter(url => url === PUBLIC_MATCHUP_SOURCES.espnStandings.NBA).length, 1);
});

test('ESPN JSON is MIME/size/structure bounded and source errors are cached without invented fallback rows', async () => {
  for (const [response, reason] of [
    [() => new Response('{bad json', { headers: { 'content-type': 'application/json' } }), 'SOURCE_JSON_INVALID'],
    [() => new Response(' '.repeat(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'application/json' } }), 'SOURCE_PAYLOAD_TOO_LARGE']
  ]) {
    let calls = 0;
    const service = createPublicMatchupService({ fetchImpl: async () => { calls++; return response(); } });
    const result = await service.get('NHL');
    assert.equal(result.status, 'UNAVAILABLE');
    assert.equal(result.sources[0].reason, reason);
    assert.equal(result.rows.length, 0);
    await service.get('NHL');
    assert.equal(calls, 1);
  }
});

test('sport-level cache coalesces requests, expires after 30 minutes, and never mutates decision fields', async () => {
  let clock = Date.parse('2026-11-28T12:00:00Z');
  let calls = 0;
  const service = createPublicMatchupService({ now: () => clock, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(options.redirect, 'error');
    if (url === PUBLIC_MATCHUP_SOURCES.espnStandings.NBA) return jsonResponse(espnFixture('NBA'));
    if (url === PUBLIC_MATCHUP_SOURCES.fantasyPros) return htmlResponse(fpComplete());
    assert.ok(Object.values(PUBLIC_MATCHUP_SOURCES.nbaHouse).includes(url));
    return htmlResponse(housePage());
  } });
  const results = await Promise.all(Array.from({ length: 20 }, () => service.get('NBA')));
  assert.equal(calls, 9);
  assert.ok(results.every(result => result === results[0]));
  assert.equal(results[0].status, 'AVAILABLE');
  assert.equal(results[0].productionEligible, false);
  assert.equal(results[0].productionWeight, 0);
  assert.equal(results[0].explanationOnly, true);
  assert.equal(results[0].coverage.teamTotalsAvailable, true);
  assert.equal(results[0].coverage.teamCoverage.teamCount, 30);
  assert.equal(results[0].coverage.positionCoverage.teamCount, 30);
  assert.equal(results[0].rows[0].cutoff, null);
  clock += MATCHUP_CACHE_MS - 1;
  await service.get('NBA');
  assert.equal(calls, 9);
  clock += 2;
  await service.get('NBA');
  assert.equal(calls, 18);
  assert.equal((await service.get('https://example.com/')).status, 'UNSUPPORTED');
  assert.equal(calls, 18);
});

test('public source 403s are not bypassed or retried per card, and unavailable datasets have no sample data', async () => {
  let clock = Date.parse('2026-11-28T12:00:00Z');
  const urls = [];
  const service = createPublicMatchupService({ now: () => clock, fetchImpl: async url => { urls.push(url); return htmlResponse('Forbidden', 403); } });
  const result = await service.get('NBA');
  assert.equal(result.status, 'UNAVAILABLE');
  assert.equal(result.rows.length, 0);
  assert.equal(result.sources.length, 9);
  assert.ok(result.sources.every(source => source.reason === 'SOURCE_HTTP_403'));
  assert.equal(new Set(urls).size, 9);
  await Promise.all(Array.from({ length: 20 }, () => service.get('NBA')));
  assert.equal(urls.length, 9);
  clock += MATCHUP_FAILURE_CACHE_MS + 1;
  await service.get('NBA');
  assert.equal(urls.length, 18);
});

test('independent NBA House rows remain cross-check-only when FantasyPros is unavailable', async () => {
  const service = createPublicMatchupService({ fetchImpl: async url => url === PUBLIC_MATCHUP_SOURCES.fantasyPros ? htmlResponse('<h1>Challenge page</h1>') : url === PUBLIC_MATCHUP_SOURCES.espnStandings.NBA ? jsonResponse(espnFixture('NBA')) : htmlResponse(housePage()) });
  const result = await service.get('NBA');
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.rows.length, 30);
  assert.ok(result.rows.every(row => row.classification === 'TEAM_ALLOWED'));
  const assists = result.crosscheck.comparisons.find(row => row.position === 'PG' && row.metric === 'assists');
  assert.equal(assists.status, 'MISSING_SOURCE_DATA');
  assert.ok(result.sources.some(source => source.name === 'NBA House' && source.rowCount > 0));
});

test('NFL partial provider failures retain available raw facts and report the missing position coverage', async () => {
  let calls = 0;
  const service = createPublicMatchupService({ fetchImpl: async url => {
    calls++;
    return url === PUBLIC_MATCHUP_SOURCES.footballDb.TE ? htmlResponse(nflPage()) : htmlResponse('Unavailable', 503);
  } });
  const result = await service.get('NFL');
  assert.equal(calls, 7);
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.rows.length, 4);
  assert.deepEqual(result.coverage.positions, ['TE']);
  assert.ok(result.coverage.missing.some(value => value.startsWith('QB passingYards: 0/32')));
});

test('payload size, MIME type, source redirect and timeout failures are bounded and redacted', async () => {
  const scenarios = [
    [async url => htmlResponse('ignored', 200, { 'content-type': url.includes('espn.com') ? 'application/json' : 'text/html', 'content-length': String(5 * 1024 * 1024) }), 'SOURCE_PAYLOAD_TOO_LARGE'],
    [async () => new Response('{}'.repeat(100), { headers: { 'content-type': 'application/octet-stream' } }), 'SOURCE_CONTENT_TYPE_NOT_HTML', 'SOURCE_CONTENT_TYPE_NOT_JSON'],
    [async () => { throw new Error('private transport host and token'); }, 'SOURCE_FETCH_FAILED'],
    [async () => { const response = htmlResponse('unexpected'); Object.defineProperty(response, 'url', { value: 'https://example.com/private' }); return response; }, 'SOURCE_REDIRECT_NOT_ALLOWED'],
    [async (_url, options) => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })), 'SOURCE_TIMEOUT']
  ];
  for (const [fetchImpl, reason, jsonReason = reason] of scenarios) {
    const service = createPublicMatchupService({ fetchImpl, timeoutMs: 10 });
    const result = await service.get('NFL');
    assert.equal(result.status, 'UNAVAILABLE');
    assert.ok(result.sources.filter(source => !source.name.startsWith('nflverse')).every(source => source.reason === (source.name === 'ESPN standings' ? jsonReason : reason)));
    assert.ok(result.sources.find(source => source.name.startsWith('nflverse'))?.reason.startsWith('NFLVERSE_'));
    assert.ok(!JSON.stringify(result).includes('private'));
  }
});

test('API accepts only a single sport code and GET; unsupported sports return precise coverage without network access', async () => {
  const response = () => ({ statusCode: 200, headers: {}, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  for (const sport of [undefined, ['NBA', 'NFL'], 'https://example.com']) {
    const res = response();
    await handler({ method: 'GET', query: { sport } }, res);
    assert.equal(res.statusCode, 400);
  }
  const post = response();
  await handler({ method: 'POST', query: { sport: 'NBA' } }, post);
  assert.equal(post.statusCode, 405);
  const other = response();
  await handler({ method: 'GET', query: { sport: 'WNBA', url: 'https://example.com' } }, other);
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.status, 'UNSUPPORTED');
  assert.deepEqual(other.body.rows, []);
  assert.equal(other.body.contract, 'edge-public-matchups-v1');
});
