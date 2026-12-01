/**
 * LANOVA Markets · Tennis — integration of GPT Work's decision-pilot methodology (handover
 * lake-intelligence@4f993f9, handover/tennis-decision-pilot-v1) into the PR #35 decision workspace.
 *
 * The two pilot evaluators are vendored byte for byte (./vendor, SHA-256 in ./MANIFEST.json) so that the 22
 * independently reconciled reference cases keep testing exactly the reviewed code. This module adds, around them:
 *   1. input validation that closes the two validation gaps found by the independent review:
 *      unknown preference values (surface, region, category) are rejected with a field error instead of silently
 *      excluding every event, and the whole derived six-week interval must lie inside the supported horizon;
 *   2. the cash ledger of every walkthrough path through the EXISTING LANOVA Finance engine (finance-1.1): no
 *      second financial engine. The pilot's weekly pre-payout check is kept as the timing rule the Finance engine's
 *      month-end view cannot see, and both are shown (see README.md, finding A1);
 *   3. explicit classification of every output: deterministic calculation, hypothetical assumption, uncalibrated
 *      model output, or blocked pending evidence. Nothing here is a calibrated forecast, and no pilot model is in the
 *      approved-model registry (decision/approved-models.json stays empty).
 * Real player decisions stay held by gate.js; this module only serves the fictional demonstration.
 */
import * as modelNs from './vendor/model.js';
import * as walkNs from './vendor/walkthrough.js';
import {forecast, validatePlan, blankPlan} from '../../../../finance/engine/model.js';

// The vendored files are UMD: CommonJS exports under Node, globals in the browser.
export const Pilot = modelNs.default ?? globalThis.Pilot;
export const Walkthrough = walkNs.default ?? globalThis.Walkthrough;
export const SOURCE = Object.freeze({repository: 'KevinKo77/lake-intelligence', branch: 'handover/tennis-decision-pilot-v1', commit: '4f993f940d1cda53acdd43f4e0b3ab4280f7576a', folder: 'handover/tennis-decision-pilot-v1'});

/** What each output is (from the independent validation report, PR35-VALIDATION.md). */
export const CLASSIFICATION = Object.freeze({
  'deterministic-calculation': 'Validated deterministic calculation: exact path weights, weighted totals, discrete P10/P90, cash ledger and reserve checks on the stated inputs.',
  'hypothetical-assumption': 'Hypothetical demonstration input: fictional events, weights, costs, prizes, settlement and protected-use mechanics.',
  'uncalibrated-model': 'Uncalibrated model output: admission, deeper-run, prize and expense figures have no out-of-sample calibration; never a forecast for a real player.',
  'blocked-pending-evidence': 'Blocked: real eligibility, debit, deadlines and feasibility need official, dated, verified evidence.',
});

// ------------------------------------------------------------------ explorer input validation (the two review gaps)
/** Values the fictional fixture can match; anything else is an input error, never a silent "no event". */
export function allowedPreferences() {
  const f = Pilot.fixture(), uniq = k => ['any', ...[...new Set(f.map(e => e[k]))].sort()];
  return {surface: uniq('surface'), region: uniq('region'), tier: uniq('tier')};
}
/** The whole six-week interval (and the protected expiry) must be real dates inside this horizon. */
export const SUPPORTED_HORIZON = Object.freeze({from: '2000-01-01', to: '2099-12-31', weeks: 6});
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const realDate = s => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const addDays = (d, n) => { const t = Date.parse(`${d}T00:00:00Z`) + n * 864e5; const x = new Date(t); return Number.isNaN(t) || x.getUTCFullYear() > 9999 ? null : x.toISOString().slice(0, 10); };

/** Field errors [{field, error}] that the vendored validator does not catch. */
export function integrationInputErrors(p) {
  const errs = [], allowed = allowedPreferences();
  for (const k of ['surface', 'region', 'tier']) if (!allowed[k].includes(p?.[k])) errs.push({field: k, error: `unknown value ${JSON.stringify(p?.[k])}; allowed: ${allowed[k].join(', ')}`});
  if (realDate(p?.start)) {
    const end = addDays(p.start, 7 * SUPPORTED_HORIZON.weeks - 1);
    if (p.start < SUPPORTED_HORIZON.from || !end || end > SUPPORTED_HORIZON.to) errs.push({field: 'start', error: `the six-week interval ${p.start} → ${end ?? 'beyond year 9999'} is outside the supported horizon ${SUPPORTED_HORIZON.from} → ${SUPPORTED_HORIZON.to}`});
  }
  if (realDate(p?.expiry) && (p.expiry < SUPPORTED_HORIZON.from || p.expiry > SUPPORTED_HORIZON.to)) errs.push({field: 'expiry', error: `protected expiry outside the supported horizon ${SUPPORTED_HORIZON.from} → ${SUPPORTED_HORIZON.to}`});
  return errs;
}

/**
 * The six-week explorer (fictional, uncalibrated). Fail closed: any vendored or integration validation error returns
 * no result. mode "intake" (a real player) always returns six held rows (gate.js adds the evidence reasons).
 */
export function evaluateExplorer(params, mode = 'demo') {
  const errors = integrationInputErrors(params);
  if (errors.length && mode === 'demo') return {gate: {actionable: false, reasons: ['invalid input']}, bad: errors.map(e => e.field), errors};
  const out = Pilot.evaluate(params, mode);
  return {...out, errors, classification: mode === 'demo' ? {weights: 'hypothetical-assumption', admissionAndRuns: 'uncalibrated-model', aggregates: 'deterministic-calculation', realDecision: 'blocked-pending-evidence'} : {realDecision: 'blocked-pending-evidence'}};
}

// ------------------------------------------------------------------ walkthrough with the LANOVA Finance engine
/**
 * Week placement of the walkthrough (it has no dates: "No dates or real eligibility are implied"). For the Finance
 * engine only, week 1 is placed at the explorer's fictional start, 2027-01-04 (weeks 1–4 in January, 5–6 in
 * February). Costs are paid in the event week; prizes settle the following week (the walkthrough's assumption).
 */
export const WALKTHROUGH_CALENDAR = Object.freeze({start: '2027-01-04', startMonth: '2027-01', eventWeek: {early: 1, local: 1, late: 4}, settlementLagWeeks: 1});
const monthOfWeek = w => (addDays(WALKTHROUGH_CALENDAR.start, 7 * (w - 1)).slice(0, 7) === '2027-01' ? 0 : 1);

/** One path → a LANOVA Finance plan (12 months; the walkthrough has no other flows, so other months are zero by assumption). */
export function pathPlan(path, reserve) {
  const plan = blankPlan({name: 'Walkthrough path (HYPOTHETICAL)', currency: 'USD', startMonth: WALKTHROUGH_CALENDAR.startMonth, horizonMonths: 12, asOf: '2026-12-01'});
  Object.assign(plan, {fictional: true, source: `HYPOTHETICAL walkthrough (${SOURCE.repository}@${SOURCE.commit.slice(0, 7)})`, openingCash: Walkthrough.startingCash, minimumCash: reserve});
  const costs = Array(12).fill(0), prizes = Array(12).fill(0), lagged = Array(12).fill(0);
  path.steps.forEach((s, i) => {
    if (s.outcome === 'held') return;
    const ev = Walkthrough.events[s.ref], w = WALKTHROUGH_CALENDAR.eventWeek[s.ref], m = monthOfWeek(w);
    costs[m] += s.outcome === 'declined' ? ev.declineCost : ev.cost;
    const prize = s.outcome === 'early exit' ? ev.earlyPrize : s.outcome === 'deeper run' ? ev.deepPrize : 0;
    if (prize) (monthOfWeek(w + WALKTHROUGH_CALENDAR.settlementLagWeeks) === m ? prizes : lagged)[m] += prize;
  });
  const line = (id, label, category, values, cashLagMonths) => ({id, label, category, values, cashLagMonths, kind: 'assumption', source: 'HYPOTHETICAL walkthrough fixture', asOf: '2026-12-01'});
  plan.lines = [line('event-costs', 'Event costs (paid in the event week)', 'operating', costs, 0), line('prize-same-month', 'Prize money settled in the month earned', 'other_revenue', prizes, 0),
    line('prize-next-month', 'Prize money settled the following month', 'other_revenue', lagged, 1)];
  return plan;
}

/** The walkthrough at a reserve, every path's cash ledger computed by the LANOVA Finance engine. */
export function evaluateWalkthrough(reserve) {
  const r = Walkthrough.evaluate(reserve), out = {reserve, startingCash: Walkthrough.startingCash, plans: {}};
  for (const plan of ['early', 'preserve']) {
    const paths = r[plan].paths.map(p => {
      const fp = pathPlan(p, reserve), problems = validatePlan(fp);
      if (problems.length) throw new Error(`Finance plan invalid: ${problems[0]}`);
      const f = forecast(fp, {scenario: 'base'}), ind = id => f.indicators.find(i => i.id === id).value;
      const weeklyLow = Math.min(...p.steps.map(s => s.cash));
      return {weight: p.prob, steps: p.steps, points: p.points, prize: p.prize, expense: p.expense, uses: p.uses,
        finance: {engine: f.engine, closingCash: ind('closingCash'), lowestMonthEndCash: ind('minimumCash'), prudentIntraMonthBound: ind('prudentLowerBound'), monthEnd: f.months.slice(0, 2).map(m => ({month: m.month, cash: m.closingCash}))},
        weeklyLowBeforePayout: weeklyLow, reserveHeld: weeklyLow >= reserve};
    });
    const mean = f => paths.reduce((s, p) => s + p.weight * f(p), 0);
    out.plans[plan] = {label: plan === 'early' ? 'Use the protected entry now' : 'Preserve it for the later event',
      paths, expected: {points: mean(p => p.points), prize: mean(p => p.prize), expense: mean(p => p.expense), uses: mean(p => p.uses), closingCash: mean(p => p.finance.closingCash)},
      lowestCashAtCheck: Math.min(...paths.map(p => p.weeklyLowBeforePayout)), lateAttempt: r[plan].lateAttempt,
      vendored: {cash: r[plan].cash, minimumCash: r[plan].minimumCash}};
  }
  out.classification = {weightsAndEvents: 'hypothetical-assumption', ledgerAndExpectations: 'deterministic-calculation', realDecision: 'blocked-pending-evidence'};
  out.notice = 'HYPOTHETICAL: fictional events, weights and protected-use mechanics; prizes assumed settled before the next decision. Not a forecast and not advice.';
  return out;
}
