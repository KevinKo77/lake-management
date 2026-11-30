/**
 * Budget allocation and cash-reserve monitoring through the EXISTING LANOVA Finance engine (lanova/finance/engine,
 * copied byte for byte from lake-intelligence; no tennis-specific financial engine).
 *
 * A scenario becomes a LANOVA Finance plan: the player's own 12-month base budget (lines in the Finance format, each
 * with its provenance), plus the expenses of the tournaments the scenario enters, in the month of each tournament week
 * (category "operating", one line per expense category). Opening cash and the minimum cash reserve are the player's.
 * The Finance engine then gives month-end cash, the lowest cash, the headroom over the reserve and its rule-based risk
 * flags. No prize money, income or result is assumed: only incomes the player entered in the base budget.
 * Budget allocation is plain arithmetic: scenario spending by category against the player's allocations.
 */
import {forecast, validatePlan, blankPlan, monthIndex} from '../../../finance/engine/model.js';
import {known} from './contracts.js';

const KIND = {observed: 'observed', assumption: 'assumption', projection: 'projection', regulatory: 'assumption'};

/** Expenses of the tournaments a scenario enters: [{tournament, week, category, amount, kind, source, asOf, label}]. */
export function scenarioExpenses(ws, scenario) {
  const out = [], missing = [];
  for (const w of scenario.weeks) {
    if (!w.tournament) continue;
    const t = ws.calendar.find(x => x.id === w.tournament);
    if (!t.expenses?.length) missing.push(`${t.id}: no expense entered`);
    for (const e of t.expenses ?? []) {
      if (!known(e.amount)) { missing.push(`${t.id} ${e.label}: ${e.amount?.missingReason ?? 'amount missing'}`); continue; }
      out.push({tournament: t.id, week: w.week, weekStart: t.weekStart, category: e.category, label: e.label, amount: e.amount.value, kind: e.amount.kind, source: e.amount.source, asOf: e.amount.asOf});
    }
  }
  return {items: out, missing};
}

/** The LANOVA Finance plan of a scenario. Throws nothing: returns {plan, problems}. */
export function financePlan(ws, scenario) {
  const b = ws.budget, problems = [];
  if (!known(b.openingCash) || !known(b.minimumReserve)) problems.push('opening cash and minimum cash reserve are required');
  const {items, missing} = scenarioExpenses(ws, scenario); problems.push(...missing.map(m => `expense missing: ${m}`));
  const plan = blankPlan({name: `${scenario.label ?? scenario.id} (tennis scenario)`, currency: ws.currency, startMonth: b.startMonth, horizonMonths: 12, asOf: ws.asOf});
  plan.fictional = ws.classification === 'hypothetical';
  plan.source = ws.classification === 'hypothetical' ? 'HYPOTHETICAL demonstration workspace' : `player workspace ${ws.player.ref}`;
  plan.openingCash = b.openingCash?.value ?? null; plan.minimumCash = b.minimumReserve?.value ?? null;
  plan.lines = structuredClone(b.baseLines ?? []);
  const byCat = new Map();
  for (const it of items) {
    const m = monthIndex(b.startMonth, it.weekStart.slice(0, 7));
    if (m === null || m < 0 || m > 11) { problems.push(`${it.tournament}: tournament month outside the 12-month budget`); continue; }
    const k = `${it.category}|${KIND[it.kind]}`;
    if (!byCat.has(k)) byCat.set(k, {id: `tn-${it.category}-${KIND[it.kind]}`.slice(0, 50), label: `Tournament ${it.category} (${KIND[it.kind]})`.slice(0, 80), category: 'operating', values: Array(12).fill(0), cashLagMonths: 0, kind: KIND[it.kind], source: `tennis scenario ${scenario.id}: ${[...new Set(items.filter(x => x.category === it.category).map(x => x.source))].join('; ')}`.slice(0, 300), asOf: ws.asOf});
    byCat.get(k).values[m] += it.amount;
  }
  plan.lines.push(...byCat.values());
  problems.push(...validatePlan(plan));
  return {plan, items, problems};
}

/** Cash monitoring of a scenario with the Finance engine (base case). Fail closed: no figure when the plan is invalid. */
export function cashMonitoring(ws, scenario) {
  const {plan, items, problems} = financePlan(ws, scenario);
  const spend = Object.fromEntries([...new Set(items.map(i => i.category))].map(c => [c, items.filter(i => i.category === c).reduce((s, i) => s + i.amount, 0)]));
  const allocation = Object.entries(ws.budget.allocations ?? {}).map(([c, f]) => ({category: c, allocated: known(f) ? f.value : null, spent: spend[c] ?? 0, remaining: known(f) ? f.value - (spend[c] ?? 0) : null, over: known(f) ? (spend[c] ?? 0) > f.value : null}));
  const unallocated = Object.keys(spend).filter(c => !(c in (ws.budget.allocations ?? {})));
  if (problems.length) return {status: 'not computed', problems, spend, total: items.reduce((s, i) => s + i.amount, 0), allocation, unallocated};
  const r = forecast(plan, {scenario: 'base'}), ind = id => r.indicators.find(i => i.id === id)?.value ?? null;
  return {status: 'computed', engine: r.engine, spend, total: items.reduce((s, i) => s + i.amount, 0), allocation, unallocated,
    lowestCash: ind('minimumCash'), headroom: ind('liquidityHeadroom'), closingCash: ind('closingCash'), months: r.months.map(m => ({month: m.month, closingCash: m.closingCash})),
    reserveBreached: r.risks.some(x => x.id === 'cash-floor' || x.id === 'negative-cash'), risks: r.risks.map(x => ({id: x.id, severity: x.severity, message: x.message})), monthEndNotice: r.monthEndNotice};
}
