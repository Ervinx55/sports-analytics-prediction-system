import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const STRATEGY = 'edge-two-leg-paper-v1';
const BUFFER = .03;
const MAX_QUOTE_AGE_MS = 30 * 60_000;
const central = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'
});
const isText = value => typeof value === 'string' && value.trim().length > 0;
const near = (a, b) => Math.abs(a - b) < 1e-8;
const round = v => Number(v.toFixed(8));
const assert = (condition, error) => { if (!condition) throw new Error(error); };
function time(value) {
  assert(typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 19) === value.slice(0, 19), 'invalid UTC timestamp');
  return Date.parse(value);
}

function lockEntry(entry, locked, cutoff, date, games) {
  assert(isText(entry.id) && isText(entry.book) &&
    Array.isArray(entry.legs) && entry.legs.length === 2, 'two exact legs and one book required');
  const starts = entry.legs.map(leg => {
    assert([leg.sport, leg.eventId, leg.selection, leg.market, leg.scope, leg.side].every(isText) &&
      (Number.isFinite(leg.line) || (leg.market === 'moneyline' && leg.line === null)), 'invalid leg');
    const start = time(leg.startsAt);
    // Strip the known SGO display prefix; the market source must resolve other aliases first.
    const id = leg.eventId.trim().replace(/^sgo:/i, '');
    const game = JSON.stringify([leg.sport.trim().toUpperCase(), id]);
    assert(id && !games.has(game), 'game reuse in paper slate');
    assert(cutoff <= start && central.format(start) === date, 'leg outside pregame slate');
    games.add(game);
    return start;
  });
  const { offer, forecast } = entry;
  assert(offer?.kind === 'actual-combined' && isText(offer.evidence) &&
    Number.isFinite(offer.grossReturn) && offer.grossReturn > 1, 'actual combined offer required');
  const quoted = time(offer.quotedAt);
  assert(quoted <= locked && locked - quoted <= MAX_QUOTE_AGE_MS, 'invalid quote time');
  assert(isText(forecast?.evidence) && Number.isFinite(forecast.lowerJointProbability) &&
    forecast.lowerJointProbability <= 1 &&
    forecast.lowerJointProbability >= 1 / offer.grossReturn + BUFFER, 'joint forecast lacks price cushion');
  assert(time(forecast.forecastAt) <= locked, 'invalid forecast time');
  return { finalStart: Math.max(...starts), grossReturn: offer.grossReturn };
}

export function summarize(records) {
  const slates = new Map();
  let previousTime = -Infinity;
  for (const record of records) {
    const { date, type, recordedAt } = record;
    const recorded = time(recordedAt);
    assert(recorded >= previousTime, 'ledger append order invalid');
    previousTime = recorded;
    if (type === 'lock') {
      const cutoff = time(record.cutoff);
      assert(!slates.has(date), 'duplicate slate lock');
      assert(central.format(cutoff) === date && recorded < cutoff &&
        central.format(recorded) === date && Array.isArray(record.entries), 'invalid pregame lock');
      const entries = new Map(), games = new Set();
      if (!record.entries.length) assert(isText(record.reason), 'pass reason required');
      for (const entry of record.entries) {
        assert(!entries.has(entry.id), 'duplicate entry');
        entries.set(entry.id, lockEntry(entry, recorded, cutoff, date, games));
      }
      slates.set(date, entries);
    } else {
      assert(type === 'grade', 'unknown ledger record type');
      const entry = slates.get(date)?.get(record.id);
      assert(entry && !entry.grade, 'unknown entry or duplicate grade');
      const { status, grossReturn, evidence } = record;
      const settled = time(record.settledAt);
      assert(recorded >= settled && settled > entry.finalStart && isText(evidence), 'invalid settlement timing or evidence');
      const expected = { hit: entry.grossReturn, miss: 0, refund: 1 };
      assert(Number.isFinite(grossReturn) && (Object.hasOwn(expected, status)
        ? near(grossReturn, expected[status])
        : status === 'adjusted' && grossReturn > 0 && grossReturn <= entry.grossReturn
          && !near(grossReturn, 1) && !near(grossReturn, entry.grossReturn)), 'invalid settlement payout');
      entry.grade = { status, net: Object.hasOwn(expected, status)
        ? expected[status] - 1 : grossReturn - 1 };
    }
  }
  const report = { strategy: STRATEGY, priceBuffer: BUFFER, slates: slates.size, passes: 0,
    entries: 0, hits: 0, misses: 0, refunds: 0, adjusted: 0, pending: 0, netUnits: 0,
    maxDrawdownUnits: 0, longestLosingSlateRun: 0 };
  let balance = 0, peak = 0, run = 0, contiguous = true;
  const timeline = [...slates.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [date, entries] of timeline) {
    if (!entries.size) { report.passes++; continue; }
    let slateNet = 0, incomplete = false, risked = false;
    for (const { grade } of entries.values()) {
      report.entries++;
      if (!grade) { report.pending++; incomplete = true; continue; }
      if (grade.status !== 'refund') risked = true;
      const field = { hit: 'hits', miss: 'misses', adjusted: 'adjusted', refund: 'refunds' }[grade.status];
      report[field]++;
      slateNet += grade.net;
    }
    report.netUnits += slateNet;
    if (incomplete) contiguous = false;
    if (!contiguous || !risked) continue;
    balance += slateNet;
    peak = Math.max(peak, balance);
    report.maxDrawdownUnits = Math.max(report.maxDrawdownUnits, peak - balance);
    run = round(slateNet) < 0 ? run + 1 : 0;
    report.longestLosingSlateRun = Math.max(report.longestLosingSlateRun, run);
    report.drawdownThrough = date;
  }
  const binary = report.hits + report.misses;
  const resolved = binary + report.adjusted;
  report.roi = resolved ? round(report.netUnits / resolved) : null;
  report.hitRate = binary ? round(report.hits / binary) : null;
  report.passRate = slates.size ? round(report.passes / slates.size) : null;
  report.netUnits = round(report.netUnits);
  report.maxDrawdownUnits = round(report.maxDrawdownUnits);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert(process.argv.length === 3, 'usage: two-leg-paper-trial.mjs private-ledger.jsonl');
    const records = readFileSync(process.argv[2], 'utf8').split(/\r?\n/)
      .map((line, i) => {
        if (!line.trim()) return null;
        const parsed = JSON.parse(line);
        assert(parsed && !Array.isArray(parsed) && typeof parsed === 'object', 'invalid record on line ' + (i + 1));
        return parsed;
      }).filter(Boolean);
    console.log(JSON.stringify(summarize(records), null, 2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
