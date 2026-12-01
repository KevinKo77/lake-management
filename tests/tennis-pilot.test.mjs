// GPT Work tennis decision pilot integrated into the PR #35 workspace: the 22 independently reconciled reference
// cases (run against the INTEGRATED engine, walkthrough cash through the LANOVA Finance engine), the two input-
// validation fixes, the nine integration gate cases with a positive control, and the vendoring integrity.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {evaluateExplorer, evaluateWalkthrough, integrationInputErrors, allowedPreferences, Pilot, Walkthrough, SOURCE} from '../lanova/markets/tennis/decision/pilot/engine.js';
import {realDecisionGate, intakeHold, GATE_CASES, REQUIRED_EVIDENCE} from '../lanova/markets/tennis/decision/pilot/gate.js';

const ACC_PATH = 'tests/fixtures/tennis/pilot/pr35-acceptance.json', ACC = JSON.parse(readFileSync(ACC_PATH, 'utf8')), TOL = ACC.absoluteTolerance;
const MANIFEST = JSON.parse(readFileSync('lanova/markets/tennis/decision/pilot/MANIFEST.json', 'utf8'));
const MODELS = JSON.parse(readFileSync('lanova/markets/tennis/decision/approved-models.json', 'utf8'));
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const compare = (actual, expected, label) => {
  if (typeof expected === 'number') assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= TOL, `${label}: got ${actual}, expected ${expected}`);
  else if (expected !== null && typeof expected === 'object') for (const [k, v] of Object.entries(expected)) compare(actual?.[k], v, `${label}.${k}`);
  else assert.equal(actual, expected, label);
};
const pick = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k]]));
const byValue = ps => ps.slice().sort((a, b) => a.prize - b.prize || a.expense - b.expense);

test('vendoring: the pilot evaluators, reference cases and calculator are byte-identical to the reviewed handover', () => {
  assert.equal(MANIFEST.source.commit, SOURCE.commit);
  for (const [path, h] of Object.entries(MANIFEST.files)) assert.equal(sha(path), h, path);
  // fingerprints recorded in the independent validation report (PR35-VALIDATION.md)
  assert.equal(sha('lanova/markets/tennis/decision/pilot/vendor/model.js'), 'ce3f3e8de57cfeed26921e263c661c7b77b88aedb8e46e6884b089037a3bf552');
  assert.equal(sha('lanova/markets/tennis/decision/pilot/vendor/walkthrough.js'), '92b2dcdf6bbf5bc5b84f052d8a8be193067ecf5e733282cd63a192a99dc3dd2a');
  assert.equal(sha(ACC_PATH), '1c25f6734e1d4d07763536f94e8b2f99baaedc51f0e3e0d8b9123a5db5d6ebd1');
  assert.equal(ACC.cases.length, 22); assert.equal(ACC.integratedGateContract.length, 9);
});

test('reference calculator: exact rational arithmetic regenerates the 22 expected outputs (same values)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr35-ref-'));
  copyFileSync('scripts/markets/tennis/pilot/pr35_reference.py', join(dir, 'pr35_reference.py'));
  execFileSync('python3', ['-I', join(dir, 'pr35_reference.py')], {stdio: 'pipe'});
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pr35-acceptance.json'), 'utf8')), ACC, 'regenerated values equal the committed acceptance file (line endings may differ)');
});

for (const c of ACC.cases) {
  test(`reference case ${c.id} (${c.target}) on the integrated engine`, () => {
    const {input, expected, target, id} = c;
    if (target === 'walkthrough') {
      const got = evaluateWalkthrough(input.reserve);
      assert.deepEqual(got, evaluateWalkthrough(input.reserve), 'deterministic replay');
      for (const [plan, want] of Object.entries(expected)) {
        const g = got.plans[plan];
        compare({...g.expected, cash: g.expected.closingCash}, pick(want.summary, ['points', 'prize', 'expense', 'uses', 'cash']), `${id}.${plan}`);
        compare(g.lowestCashAtCheck, want.summary.worstCash, `${id}.${plan}.minimumCash`); compare(g.lateAttempt, want.lateAttempt, `${id}.${plan}.lateAttempt`);
        assert.equal(g.paths.length, want.paths.length);
        const mine = g.paths.map(p => ({points: p.points, prize: p.prize, expense: p.expense, uses: p.uses, weight: p.weight, cash: p.finance.closingCash, cashLow: p.weeklyLowBeforePayout}));
        compare(byValue(mine), byValue(want.paths).map(p => pick(p, ['points', 'prize', 'expense', 'uses', 'weight', 'cash', 'cashLow'])), `${id}.${plan}.paths`);
      }
      return;
    }
    const params = {...ACC.explorerBaseline, ...input.overrides}, mode = target === 'intake' ? 'intake' : 'demo';
    const actual = evaluateExplorer(params, mode);
    assert.deepEqual(actual, evaluateExplorer(params, mode), 'deterministic replay'); assert.equal(actual.gate.actionable, false);
    if (target === 'invalid') { assert.equal(actual.result, undefined); assert.ok(actual.bad.includes(expected.badIncludes), actual.bad.join(', ')); return; }
    if (target === 'intake') { assert.equal(actual.result, undefined); assert.equal(actual.calendar.length, expected.weeksHeld); assert.ok(actual.calendar.every(r => r.status === 'Held' && r.alternatives === expected.alternatives && r.metrics === expected.metrics)); return; }
    const {summary, calendar} = actual.result[input.policy][input.scenario || 'base'];
    assert.equal(calendar.length, 6);
    for (const row of calendar) { compare(row.choices.reduce((a, [, w]) => a + w, 0), 1, `${id}.weeklyMass`); assert.ok(row.remaining >= -TOL); }
    if (target === 'hold') {
      compare(summary, pick(expected, ['cash', 'points', 'prize', 'expense', 'uses']), `${id}.summary`);
      assert.equal(calendar.filter(r => r.choices.every(([k]) => k === 'Hold / rest · hold')).length, expected.weeksHeld);
    } else if (target === 'policy') {
      compare(summary, expected.summary, `${id}.summary`); compare(calendar[0].use, expected.week1Uses, `${id}.week1Uses`); compare(calendar[1].use, expected.week2Uses, `${id}.week2Uses`);
      compare(calendar[1].choices.find(([l]) => l.endsWith('· protected'))[1], expected.week2ProtectedAttempt, `${id}.week2ProtectedAttempt`);
      assert.ok(calendar.slice(2).every(r => r.choices.every(([k]) => k === 'Hold / rest · hold')));
    } else {
      compare(summary, expected.summary, `${id}.summary`); compare(calendar, expected.calendar, `${id}.calendar`);
      const row = calendar[expected.selectedWeek - 1], option = row.options.find(o => o.id === expected.selectedFixture);
      assert.equal(option.route, expected.selectedRoute); assert.equal(row.choices.length, 1); assert.equal(row.choices[0][0], `${option.name} · ${option.route}`);
    }
  });
}

test('review gap 1 fixed: an unknown preference value is a field error, never a silent zero-point result', () => {
  const probe = {...Pilot.demo, surface: 'sand'};
  assert.ok(Pilot.evaluate(probe).result, 'the vendored evaluator alone still returns a result (the documented gap)');
  const r = evaluateExplorer(probe); assert.equal(r.result, undefined); assert.deepEqual(r.bad, ['surface']); assert.match(r.errors[0].error, /unknown value "sand"; allowed: any, clay, hard/);
  for (const [k, v] of [['region', 'East'], ['tier', 'masters']]) assert.deepEqual(evaluateExplorer({...Pilot.demo, [k]: v}).bad, [k]);
  assert.deepEqual(allowedPreferences(), {surface: ['any', 'clay', 'hard'], region: ['any', 'North', 'South'], tier: ['any', 'challenger', 'major', 'tour']});
  assert.ok(evaluateExplorer({...Pilot.demo, surface: 'clay'}).result, 'a recognised value still filters as before');
});

test('review gap 2 fixed: the whole derived six-week interval must lie inside the supported horizon', () => {
  const probe = {...Pilot.demo, start: '9999-12-30', expiry: '9999-12-31'};
  assert.ok(Pilot.evaluate(probe).result, 'the vendored evaluator alone still emits projections (the documented gap)');
  const r = evaluateExplorer(probe); assert.equal(r.result, undefined); assert.ok(r.bad.includes('start'));
  assert.ok(evaluateExplorer({...Pilot.demo, start: '2099-11-23'}).bad?.includes('start'), 'end 2100-01-03 crosses the horizon');
  assert.ok(evaluateExplorer({...Pilot.demo, start: '2099-11-16', expiry: '2099-12-31'}).result, 'end 2099-12-27 is inside');
  assert.deepEqual(integrationInputErrors(Pilot.demo), []);
});

test('LANOVA Finance engine: every walkthrough path ledger reproduces the reconciled cash; month-end view exposes the payout-timing assumption', () => {
  const w = evaluateWalkthrough(1500);
  for (const plan of Object.values(w.plans)) for (const p of plan.paths) {
    assert.equal(p.finance.engine, 'finance-1.1'); assert.equal(p.finance.closingCash, Walkthrough.startingCash + p.prize - p.expense);
    assert.ok(p.finance.prudentIntraMonthBound <= p.weeklyLowBeforePayout + 1e-9, 'the Finance prudent bound is never less conservative than the weekly check');
  }
  assert.equal(w.plans.early.expected.closingCash, 3900); assert.equal(w.plans.preserve.expected.closingCash, 4256);
  // preserve paths admitted to the late event: had the local prize not settled first (same month), cash would fall to 1,000 (declined: 3,000)
  assert.deepEqual(w.plans.preserve.paths.filter(p => p.steps.some(s => s.ref === 'late' && s.outcome !== 'held')).map(p => [p.steps[1].outcome, p.finance.prudentIntraMonthBound]).sort(), [['declined', 3000], ['deeper run', 1000], ['early exit', 1000]]);
  assert.deepEqual(w.classification, {weightsAndEvents: 'hypothetical-assumption', ledgerAndExpectations: 'deterministic-calculation', realDecision: 'blocked-pending-evidence'});
});

// ------------------------------------------------------------------ nine integration gate cases (one fault at a time)
const AS_OF = '2027-01-01T09:00:00Z';
const ev = (type, extra = {}) => ({id: `test-${type}`, type, source: 'internal verified TEST fixture (fictional)', capturedAt: '2026-12-30T10:00:00Z', effectiveFrom: '2026-12-01', effectiveTo: '2027-03-01', version: '1', reviewer: 'test reviewer', rights: 'internal-test', status: 'verified', ...extra});
function complete() {
  return {asOf: AS_OF, start: '2027-01-04', preferences: {surface: 'hard', region: 'any', tier: 'any'}, conflicts: [], evidence: {
    applicableRuleVersion: ev('applicableRuleVersion'), datedEntryAndWithdrawalEvidence: ev('datedEntryAndWithdrawalEvidence', {events: [{event: 'fictional-1', timeZone: 'Europe/Paris', entryDeadline: '2026-12-29T12:00:00Z', withdrawalDeadline: '2027-01-02T12:00:00Z'}]}),
    reconciledProtectedUseLedger: ev('reconciledProtectedUseLedger', {granted: 3, remaining: 2, transactions: [{kind: 'debit', event: 'x'}, {kind: 'debit', event: 'y'}, {kind: 'reversal', event: 'y'}]}),
    officialProtectedWindow: ev('officialProtectedWindow'), datedOfficialRanking: ev('datedOfficialRanking'), applicableEventDebitRule: ev('applicableEventDebitRule')}};
}
const FAULTS = {
  applicableRuleVersion: i => { delete i.evidence.applicableRuleVersion; },
  datedEntryAndWithdrawalEvidence: i => { delete i.evidence.datedEntryAndWithdrawalEvidence.events[0].timeZone; },
  reconciledProtectedUseLedger: i => { i.evidence.reconciledProtectedUseLedger.remaining = 3; },
  officialProtectedWindow: i => { i.evidence.officialProtectedWindow.status = 'pending'; },
  datedOfficialRanking: i => { i.evidence.datedOfficialRanking.effectiveTo = '2026-12-15'; },
  applicableEventDebitRule: i => { i.evidence.applicableEventDebitRule.status = 'unavailable'; },
  unresolvedSourceConflict: i => { i.conflicts.push({types: ['datedOfficialRanking', 'officialProtectedWindow'], note: 'two sources disagree'}); },
  recognizedPreferenceValues: i => { i.preferences.surface = 'sand'; },
  supportedCalendarHorizon: i => { i.start = '9999-12-30'; },
};
test('gate: the nine integration cases each hold with a recorded reason; the positive control shows eligibility but no recommendation', () => {
  assert.deepEqual(Object.keys(FAULTS).sort(), ACC.integratedGateContract.map(g => g.input.missingOrInvalid).sort()); assert.deepEqual([...GATE_CASES].sort(), Object.keys(FAULTS).sort());
  const ok = realDecisionGate(complete(), MODELS);
  assert.equal(ok.eligibilityVisible, true, ok.reasons.join('; ')); assert.equal(ok.actionable, false); assert.deepEqual(ok.recommendations, []); assert.match(ok.reasons[0], /Eligibility hold for real player decisions/);
  for (const g of ACC.integratedGateContract) {
    const input = complete(); FAULTS[g.input.missingOrInvalid](input); const r = realDecisionGate(input, MODELS);
    assert.equal(r.actionable, g.expected.actionable, g.id); assert.deepEqual(r.recommendations, g.expected.recommendations, g.id); assert.equal(r.eligibilityVisible, false, g.id);
    assert.ok(r.reasons.length >= 1 && r.reasons.some(x => x.startsWith(g.input.missingOrInvalid)), `${g.id}: ${r.reasons.join('; ')}`);
    assert.deepEqual(r.routes, [], g.id);
  }
  for (const s of ['pending', 'expired', 'disputed', 'unavailable']) { const i = complete(); i.evidence.datedOfficialRanking.status = s; assert.match(realDecisionGate(i, MODELS).reasons.join(' '), new RegExp(`test-datedOfficialRanking\\]: ${s}`)); }
  const late = complete(); late.evidence.datedOfficialRanking.capturedAt = '2027-01-02T00:00:00Z'; assert.match(realDecisionGate(late, MODELS).reasons.join(' '), /captured after the decision time/);
  assert.equal(Object.keys(REQUIRED_EVIDENCE).length, 6);
});

test('intake: empty or complete private intake returns six held rows and never a route, score or strategy', () => {
  for (const input of [{}, complete()]) { const r = intakeHold(input, MODELS); assert.equal(r.weeks.length, 6); assert.ok(r.weeks.every(w => w.status === 'Held' && w.metrics === null && w.alternatives === null)); assert.deepEqual(r.recommendations, []); assert.equal(r.actionable, false); }
});

test('model registry: no pilot model is approved; uncalibrated outputs stay labelled', () => {
  assert.deepEqual(MODELS.models, []);
  const e = evaluateExplorer(Pilot.demo); assert.equal(e.classification.admissionAndRuns, 'uncalibrated-model'); assert.equal(e.gate.actionable, false);
});
