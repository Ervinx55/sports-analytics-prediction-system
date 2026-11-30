import test from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../../scripts/edge-lab/two-leg-paper-trial.mjs';

const leg = (id, market = 'rebounds') => ({
  sport: 'NBA', eventId: id, startsAt: '2026-12-01T02:00:00Z',
  selection: market === 'rebounds' ? 'Example player' : 'Example team',
  market, scope: 'FULL_GAME', side: market === 'rebounds' ? 'OVER' : 'HOME',
  line: market === 'rebounds' ? 7.5 : null
});
const entry = (id = 'a', events = ['alpha', 'bravo']) => ({
  id, book: 'test-book', legs: [leg(events[0]), leg(events[1], 'moneyline')],
  offer: { kind: 'actual-combined', quotedAt: '2026-12-01T00:55:00Z',
    grossReturn: 2, evidence: 'quote-7' },
  forecast: { lowerJointProbability: 0.57, forecastAt: '2026-12-01T00:58:00Z', evidence: 'validated-example-v1' }
});
const slate = (entries = [entry()]) => ({
  type: 'lock', date: '2026-11-30', cutoff: '2026-12-01T01:00:00Z',
  recordedAt: '2026-12-01T00:59:00Z', entries
});
const grade = (status, grossReturn) => ({
  type: 'grade', date: '2026-11-30', id: 'a', status, grossReturn,
  settledAt: '2026-12-01T05:50:00Z', recordedAt: '2026-12-01T06:00:00Z', evidence: 'settlement-7'
});

test('flat paper baseline grades exact quotes, with no stakes placed', () => {
  const report = summarize([slate(), grade('hit', 2)]);
  assert.equal(report.hits, 1);
  assert.equal(report.netUnits, 1);
  assert.equal(report.roi, 1);
  assert.equal(report.pending, 0);
  assert.equal(report.hitRate, 1);
});
test('blocks repeated games including prefixed aliases, even across slips', () => {
  assert.throws(() => summarize([slate([entry('a', ['alpha', 'sgo:alpha'])])]), /game reuse/);
  assert.throws(() => summarize([slate([entry(), entry('b', ['charlie', 'sgo:bravo'])])]), /game reuse/);
});
test('blocks unsupported quotes, insufficient price cushion and post-lock evidence', () => {
  const e = entry();
  assert.throws(() => summarize([slate([{...e, offer: {...e.offer, kind: 'multiplied'}}])]), /actual combined/);
  assert.throws(() => summarize([slate([{...e, forecast: {...e.forecast, lowerJointProbability: .51}}])]), /price cushion/);
  assert.throws(() => summarize([slate([{...e, forecast: {...e.forecast, forecastAt: '2026-12-01T01:00:00Z'}}])]), /forecast time/);
  assert.throws(() => summarize([slate([{...e, offer: {...e.offer, quotedAt: '2026-12-01T01:00:00Z'}}])]), /quote time/);
});
test('keeps passes, missing grades, refunds and adjusted payouts separate', () => {
  const pass = {...slate([]), date: '2026-11-29', cutoff: '2026-11-30T01:00:00Z', recordedAt: '2026-11-30T00:59:00Z', reason: 'no verified quote'};
  const pending = summarize([pass, slate()]);
  assert.deepEqual([pending.passes, pending.pending, pending.roi, pending.hitRate], [1, 1, null, null]);
  assert.deepEqual([summarize([slate(), grade('refund', 1)]).refunds, summarize([slate(), grade('refund', 1)]).roi], [1, null]);
  const adjusted = summarize([slate(), grade('adjusted', 1.2)]);
  assert.equal(adjusted.adjusted, 1);
  assert.ok(Math.abs(adjusted.roi - .2) < 1e-10);
});
test('rejects duplicate grades, early grades, and unexplained different payouts', () => {
  const hit = grade('hit', 2);
  assert.throws(() => summarize([slate(), hit, hit]), /duplicate/);
  assert.throws(() => summarize([slate(), {...hit, recordedAt: '2026-12-01T01:59:00Z'}]), /settlement timing/);
  assert.throws(() => summarize([slate(), {...hit, settledAt: '2026-12-01T06:10:00Z'}]), /settlement timing/);
  assert.throws(() => summarize([slate(), grade('hit', 3)]), /settlement payout/);
});
test('reports worst losing stretch by slate without hiding simultaneous losses', () => {
  const a = slate([entry(), entry('b', ['charlie', 'delta'])]);
  const report = summarize([a, grade('miss', 0), {...grade('miss', 0), id: 'b'}]);
  assert.deepEqual([report.netUnits, report.maxDrawdownUnits, report.longestLosingSlateRun], [-2, 2, 1]);
});
