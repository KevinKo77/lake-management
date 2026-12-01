// LANOVA Markets · Tennis Decision Workspace — contracts, eligibility (fail closed), ledger, Finance-engine reuse,
// engine interface, decision history and privacy gate. Hypothetical data only; "private" variants exist in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateWorkspace, factProblems, windowWeeks, CONTRACT_VERSION} from '../lanova/markets/tennis/decision/contracts.js';
import {entryOptions, calendarOptions} from '../lanova/markets/tennis/decision/eligibility.js';
import {expirySchedule, pointsAtStake} from '../lanova/markets/tennis/decision/ledger.js';
import {financePlan, cashMonitoring} from '../lanova/markets/tennis/decision/finance-adapter.js';
import {evaluateScenario, compareScenarios, workloadChecks} from '../lanova/markets/tennis/decision/planning.js';
import {buildRequest, responseProblems, runEngine, registryProblems, ENGINE_INTERFACE} from '../lanova/markets/tennis/decision/engine-interface.js';
import {appendDecision, verifyHistory, reproduce} from '../lanova/markets/tennis/decision/history.js';
import {forecast} from '../lanova/finance/engine/model.js';
import {checkTennis} from '../scripts/markets/tennis/check_tennis.mjs';

const WS = JSON.parse(readFileSync('tests/fixtures/tennis/workspace-hypothetical.json', 'utf8')), REG = JSON.parse(readFileSync('lanova/markets/tennis/decision/approved-models.json', 'utf8'));
const clone = o => structuredClone(o);
/** In memory only: the hypothetical workspace treated as a private one whose rules, approval and cut-offs are verified. */
function verified() {
  const ws = clone(WS); ws.classification = 'private'; delete ws.notice;
  Object.assign(ws.regulations[0], {verified: true, verifiedBy: 'test', verifiedOn: '2026-11-30'}); ws.player.protectedRanking.approval.verified = true;
  for (const t of ws.calendar) for (const k of ['mainDraw', 'qualifying']) { ws.calendar.find(x => x.id === t.id).cutoffs[k] = {...t.cutoffs[k], kind: 'observed'}; delete ws.calendar.find(x => x.id === t.id).cutoffs[k].uncertainty; }
  return ws;
}
const T = (ws, id) => ws.calendar.find(t => t.id === id), opt = (ws, id, r) => entryOptions(ws, T(ws, id)).find(o => o.route === r);

test('contracts: the hypothetical workspace is valid and labelled; missing values are null with a reason, never 0', () => {
  assert.deepEqual(validateWorkspace(WS), []); assert.equal(WS.classification, 'hypothetical'); assert.match(WS.notice, /HYPOTHETICAL/); assert.equal(WS.contractVersion, CONTRACT_VERSION);
  const a = clone(WS); delete a.notice; assert.ok(validateWorkspace(a).some(x => /HYPOTHETICAL/.test(x)));
  const b = clone(WS); b.contractVersion = '0.9.0'; assert.ok(validateWorkspace(b).some(x => /not supported/.test(x)));
  assert.ok(factProblems({value: null}, 'x').length, 'null without missingReason'); assert.deepEqual(factProblems({value: null, missingReason: 'not published'}, 'x'), []);
  assert.ok(factProblems({value: 100, kind: 'projection', source: 's', asOf: '2026-11-30', uncertainty: {low: 110, high: 120, basis: 'b'}}, 'x').some(x => /outside its uncertainty/.test(x)));
  const c = clone(WS); c.scenarios[0].weeks[0].tournament = 'hyp-harbour-500'; assert.ok(validateWorkspace(c).some(x => /not played that week/.test(x)));
  const d = clone(WS); d.window.startWeek = '2027-01-05'; assert.ok(validateWorkspace(d).some(x => /Monday/.test(x)));
  assert.deepEqual(windowWeeks(WS).map(w => w.start), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08']);
});

test('eligibility: cut-off ranges give eligible / uncertain / ineligible; a passed deadline is ineligible; never actionable on projections', () => {
  const ws = clone(WS);
  assert.equal(opt(ws, 'hyp-coastal-challenger', 'main-draw-direct').status, 'eligible');   // 142 ≤ 160 (low end)
  assert.equal(opt(ws, 'hyp-coastal-challenger', 'main-draw-direct').actionable, false, 'projected cut-off, hypothetical workspace');
  ws.player.currentRanking.rank.value = 170; assert.equal(opt(ws, 'hyp-coastal-challenger', 'main-draw-direct').status, 'uncertain');   // inside 160–200
  ws.player.currentRanking.rank.value = 250; assert.equal(opt(ws, 'hyp-coastal-challenger', 'main-draw-direct').status, 'ineligible');
  const p = clone(WS); assert.equal(opt(p, 'hyp-coastal-250', 'main-draw-direct').status, 'ineligible'); assert.match(opt(p, 'hyp-coastal-250', 'main-draw-direct').reasons.join(' '), /deadline 2026-11-24 has passed/);
  assert.equal(opt(p, 'hyp-major', 'wildcard').status, 'uncertain');
  const m = clone(WS); m.player.currentRanking.rank = {value: null, missingReason: 'not published this week'}; assert.equal(opt(m, 'hyp-harbour-500', 'main-draw-direct').status, 'blocked');
});

test('protected ranking: blocked unless regulation AND approval are verified; uses, validity and categories enforced', () => {
  assert.equal(opt(WS, 'hyp-harbour-500', 'protected-ranking').status, 'blocked');
  assert.match(opt(WS, 'hyp-harbour-500', 'protected-ranking').reasons.join(' '), /regulation hypothetical-tour-rules@0.1 not verified/);
  const v = verified(), o = opt(v, 'hyp-indoor-250', 'protected-ranking'); assert.equal(o.status, 'eligible'); assert.equal(o.actionable, true, o.reasons.join('; '));   // protected rank 58 ≤ observed cut-off 85
  assert.equal(opt(v, 'hyp-harbour-500', 'protected-ranking').status, 'ineligible', 'protected rank 58 > cut-off 45: the cut-off still decides');
  const u = verified(); u.player.protectedRanking.usesRemaining.value = 0; assert.equal(opt(u, 'hyp-coastal-challenger', 'protected-ranking').status, 'ineligible');
  const x = verified(); x.player.protectedRanking.validUntil.value = '2027-01-10'; assert.equal(opt(x, 'hyp-clay-250', 'protected-ranking').status, 'ineligible');
  const c = verified(); c.regulations[0].parameters.protectedRanking.eligibleCategories = ['challenger']; assert.equal(opt(c, 'hyp-indoor-250', 'protected-ranking').status, 'ineligible'); assert.match(opt(c, 'hyp-indoor-250', 'protected-ranking').reasons.join(' '), /category 250 not covered/);
  const n = verified(); delete n.regulations[0].parameters.protectedRanking.eligibleCategories; assert.equal(opt(n, 'hyp-harbour-500', 'protected-ranking').status, 'blocked');
  const r = verified(); r.player.protectedRanking.status = 'requested'; assert.equal(opt(r, 'hyp-harbour-500', 'protected-ranking').status, 'blocked');
  const k = verified(); k.player.protectedRanking.usesRemaining = {...k.player.protectedRanking.usesRemaining, kind: 'assumption'}; assert.equal(opt(k, 'hyp-harbour-500', 'protected-ranking').status, 'blocked');
});

test('Finance reuse: scenario cash comes from the LANOVA Finance engine itself; missing costs fail closed; allocations are plain arithmetic', () => {
  const s = WS.scenarios[0], {plan, problems} = financePlan(WS, s); assert.deepEqual(problems, []);
  const direct = forecast(plan, {scenario: 'base'}), c = cashMonitoring(WS, s);
  assert.equal(c.lowestCash, direct.indicators.find(i => i.id === 'minimumCash').value); assert.equal(c.engine, 'finance-1.1');
  assert.equal(c.total, s.weeks.filter(w => w.tournament).flatMap(w => T(WS, w.tournament).expenses).reduce((t, e) => t + e.amount.value, 0));
  assert.equal(plan.lines.filter(l => l.id.startsWith('tn-')).reduce((t, l) => t + l.values.reduce((a, b) => a + b, 0), 0), c.total, 'every tournament cost is in the Finance plan once');
  assert.ok(!plan.lines.some(l => /prize/i.test(l.label)), 'no prize money assumed');
  for (const a of c.allocation) assert.equal(a.remaining, a.allocated - a.spent);
  const m = clone(WS); m.calendar[1].expenses[0].amount = {value: null, missingReason: 'quote pending'}; const cm = cashMonitoring(m, m.scenarios[0]);
  assert.equal(cm.status, 'not computed'); assert.match(cm.problems.join(' '), /quote pending/);
  const low = clone(WS); low.budget.openingCash.value = 20000; assert.equal(cashMonitoring(low, low.scenarios[0]).reserveBreached, true);
});

test('points ledger: drops per week, unknown expiries listed, points tables blocked under an unverified regulation; no projected total', () => {
  const x = expirySchedule(WS);
  assert.deepEqual(x.weeks.map(w => w.points), [0, 90, 45, 0, 100, 0]); assert.equal(x.weeks.at(-1).cumulativeDropping, 235);
  assert.equal(x.unknownExpiry.length, 1); assert.equal(x.reconciles, true); assert.ok(!('projectedPoints' in x));
  assert.equal(pointsAtStake(WS, T(WS, 'hyp-major')).status, 'blocked'); assert.equal(pointsAtStake(verified(), T(verified(), 'hyp-major')).status, 'available');
});

test('scenarios: constraints, protected-ranking uses and actionability (hypothetical never; private only when every input is firm)', () => {
  const c = compareScenarios(WS); assert.equal(c.status, 'compared'); assert.ok(c.scenarios.every(s => !s.actionable && /HYPOTHETICAL/.test(s.reasons[0])));
  const w = clone(WS); w.scenarios[0].weeks[3] = {week: 4, tournament: 'hyp-indoor-250', route: 'main-draw-direct'};   // week 4 is not an indoor week → invalid
  assert.ok(validateWorkspace(w).length);
  const u = clone(WS); u.constraints.unavailableWeeks = ['2027-01-04']; assert.ok(workloadChecks(u, u.scenarios[0]).checks.some(k => k.id === 'unavailableWeeks' && k.violated));
  const k = clone(WS); k.constraints.maxConsecutiveTournamentWeeks.value = 2; assert.ok(evaluateScenario(k, k.scenarios[0]).reasons.some(r => /consecutive tournament weeks 3/.test(r)));
  const v = verified(); v.player.protectedRanking.usesRemaining.value = 2; assert.ok(evaluateScenario(v, v.scenarios[1]).reasons.some(r => /used 4 time\(s\), 2 left/.test(r)));
  const ok = verified(), e = evaluateScenario(ok, ok.scenarios[2]);
  assert.equal(e.actionable, true, e.reasons.join('; ')); assert.equal(e.quantitative.status, 'no validated model');
  const bad = verified(); bad.regulations[0].verified = false; assert.equal(evaluateScenario(bad, bad.scenarios[1]).actionable, false);
});

// ------------------------------------------------------------------ engine interface (a test model, in memory only)
const TEST_REG = {schema: 'lanova-tennis-approved-models-v1', models: [{id: 'test-model', version: '1.0.0', specification: 'test', validationReport: 'test', reviewedBy: 'test', reviewedOn: '2026-11-30', outputs: ['entry-acceptance', 'round-reached'], regulations: ['hypothetical-tour-rules@0.1']}]};
const good = req => ({interface: ENGINE_INTERFACE, requestId: req.requestId, model: req.model, regulations: req.regulations, status: 'ok', missing: [],
  outputs: [{kind: 'round-reached', subject: {tournament: 'hyp-harbour-challenger'}, estimate: {type: 'distribution', support: ['R32', 'R16', 'QF'], probabilities: [0.5, 0.3, 0.2]}, uncertainty: {method: 'distribution'}, assumptions: []},
    {kind: 'entry-acceptance', subject: {tournament: 'hyp-major'}, estimate: {type: 'probability', value: 0.7}, uncertainty: {method: 'bootstrap', interval: [0.6, 0.8], level: 0.8}, assumptions: ['test']}],
  reproducibility: {seed: req.seed, inputHash: req.inputHash, deterministic: true}});

test('engine interface: no approved model → nothing shown; requests are reproducible; valid responses accepted', async () => {
  assert.deepEqual(registryProblems(REG), []); assert.equal(REG.models.length, 0);
  const req = await buildRequest(WS, 'a-ordinary', {id: 'test-model', version: '1.0.0'});
  assert.equal(req.inputHash, (await buildRequest(WS, 'a-ordinary', {id: 'test-model', version: '1.0.0'})).inputHash, 'same inputs, same hash');
  assert.ok(!JSON.stringify(req.inputs).includes('displayName'), 'no free-text personal field sent');
  assert.equal((await runEngine(async () => { throw new Error('must not be called'); }, req, REG)).status, 'no validated model');
  const r = await runEngine(async q => good(q), req, TEST_REG); assert.equal(r.status, 'accepted', JSON.stringify(r.problems)); assert.match(r.outputHash, /^[0-9a-f]{64}$/);
});

test('engine interface: fail closed on bad probabilities, missing uncertainty, blocked entries, regulation drift, non-determinism, missing data', async () => {
  const req = await buildRequest(WS, 'b-protected', {id: 'test-model', version: '1.0.0'});
  const mod = f => async q => { const r = good(q); f(r); return r; };
  const cases = [[r => { r.outputs[1].estimate.value = 1.2; r.outputs[1].subject.tournament = 'x'; }, /probability outside/], [r => { delete r.outputs[1].uncertainty; r.outputs[1].subject.tournament = 'x'; }, /uncertainty is required/],
    [r => { r.outputs[0].estimate.probabilities = [0.5, 0.3, 0.3]; }, /summing to 1/], [r => { r.regulations = ['other@1']; }, /regulation versions differ/],
    [r => { r.status = 'insufficient-data'; }, /no output may accompany|lists the missing/], [r => { r.outputs[0].kind = 'prize-money'; }, /not declared/]];
  for (const [f, re] of cases) { const x = await runEngine(mod(f), req, TEST_REG); assert.equal(x.status, 'rejected'); assert.ok(x.problems.some(p => re.test(p)), `${re}: ${x.problems.join('; ')}`); }
  // b-protected: every entry is blocked (unverified rules) → any output about them is refused
  const blocked = await runEngine(async q => good(q), req, TEST_REG); assert.equal(blocked.status, 'rejected'); assert.ok(blocked.problems.some(p => /blocked or ineligible \(fail closed\)/.test(p)));
  let n = 0; const flaky = await runEngine(async q => { const r = good(await buildRequest(WS, 'a-ordinary', q.model)); r.requestId = q.requestId; r.reproducibility.inputHash = q.inputHash; r.regulations = q.regulations; r.outputs = r.outputs.slice(0, 1); r.outputs[0].subject.tournament = 'y'; r.outputs[0].estimate.probabilities = n++ ? [0.4, 0.4, 0.2] : [0.5, 0.3, 0.2]; return r; }, req, TEST_REG);
  assert.equal(flaky.status, 'rejected'); assert.match(flaky.problems[0], /different outputs/);
  const missing = await runEngine(async q => ({...good(q), status: 'insufficient-data', outputs: [], missing: [{field: 'inputs.pointsLedger', reason: 'test'}]}), req, TEST_REG); assert.equal(missing.status, 'accepted');
});

test('decision history: hash-chained, tamper-evident, reproducible from the recorded inputs', async () => {
  let ws = await appendDecision(clone(WS), {scenario: 'c-light', decision: 'Demonstration decision', decidedBy: 'test', decidedOn: '2026-11-30'});
  ws = await appendDecision(ws, {scenario: 'a-ordinary', decision: 'Second', decidedBy: 'test', decidedOn: '2026-11-30'});
  assert.deepEqual(await verifyHistory(ws), []); assert.equal(ws.history[1].prev, ws.history[0].hash); assert.equal(ws.history[0].actionableAtDecision, false);
  assert.deepEqual(await reproduce(ws.history[1], ws), {reproduced: true});
  const t = clone(ws); t.history[0].decision = 'altered'; assert.ok((await verifyHistory(t)).some(p => /altered/.test(p)));
  const u = clone(ws); u.budget.openingCash.value += 1; assert.equal((await reproduce(ws.history[1], u)).reproduced, false);
  await assert.rejects(appendDecision(clone(WS), {scenario: 'zzz', decision: 'x', decidedBy: 'y', decidedOn: '2026-11-30'}));
});

test('privacy gate: no private workspace may be tracked; hypothetical ones only under the fixtures; restricted data rules unchanged', () => {
  assert.deepEqual(checkTennis().problems, []);
  const priv = JSON.stringify({...WS, classification: 'private', notice: undefined});
  const run = (path, text) => checkTennis({read: p => (p === path ? Buffer.from(text) : readFileSync(p)), tracked: () => [path, 'lanova/markets/tennis/data/tennis.json']}).problems;
  assert.ok(run('docs/player.json', priv).some(p => /private decision workspace may never be committed/.test(p)));
  assert.ok(run('tests/fixtures/tennis/player.json', priv).some(p => /private decision workspace may never be committed/.test(p)));
  assert.ok(run('docs/demo.json', JSON.stringify(WS)).some(p => /hypothetical workspaces live under/.test(p)));
  assert.ok(run('notes/x.json', '{"classification": "private"}').some(p => /private classification/.test(p)));
});
