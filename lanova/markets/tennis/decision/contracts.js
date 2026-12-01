/**
 * LANOVA Markets · Tennis — Decision Workspace contracts (versioned). Pure functions, Node and browser.
 *
 * A workspace holds ONE player's planning inputs: current and protected ranking, protected-ranking approval and
 * remaining uses, the regulations it relies on (versioned, verified or not), the tournament calendar with entry
 * deadlines and cut-offs, the ranking-point expiration ledger, the player's own budget and tournament expenses,
 * travel and workload constraints, and six-week planning scenarios.
 *
 * PRIVACY: a workspace is classified "private" (a real player: never committed, never sent anywhere — loaded from a
 * local file in the browser) or "hypothetical" (a permanently labelled demonstration). The public repository may hold
 * hypothetical workspaces only, under tests/fixtures/tennis/ (enforced by scripts/markets/tennis/check_tennis.mjs).
 *
 * Every input that matters carries its provenance as a Fact: {value, kind, source, asOf, verified?, uncertainty?}.
 *   kind: observed (published or documented), assumption (the player's own estimate), projection (someone's expected
 *   value, e.g. an expected entry cut-off), regulatory (a rule parameter, valid only with its regulation version).
 *   A missing value is null with `missingReason` — never 0 and never a default.
 * Nothing here computes a probability, a forecast or an optimum: those belong to validated quantitative models
 * connected through engine-interface.js.
 */
export const WORKSPACE_SCHEMA = 'lanova-tennis-workspace-v1';
export const CONTRACT_VERSION = '1.0.0';
export const CLASSIFICATIONS = Object.freeze(['private', 'hypothetical']);
export const FACT_KINDS = Object.freeze(['observed', 'assumption', 'projection', 'regulatory']);
export const PR_STATUSES = Object.freeze(['none', 'requested', 'approved', 'expired', 'refused']);
export const ROUTES = Object.freeze(['main-draw-direct', 'qualifying', 'protected-ranking', 'wildcard', 'alternate']);
export const EXPENSE_CATEGORIES = Object.freeze(['travel', 'accommodation', 'coach', 'physio', 'stringing', 'entry-fee', 'other']);
export const WINDOW_WEEKS = 6;
const ISO = /^\d{4}-\d{2}-\d{2}$/, ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const isoDate = v => typeof v === 'string' && ISO.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const isMonday = d => isoDate(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
/** Monday of each planning week (1..6). */
export const windowWeeks = ws => Array.from({length: WINDOW_WEEKS}, (_, i) => ({week: i + 1, start: addDays(ws.window.startWeek, 7 * i), end: addDays(ws.window.startWeek, 7 * i + 6)}));

/** Problems of one Fact. `type`: 'int' | 'money' | 'date' | 'bool' | 'any'. */
export function factProblems(f, path, type = 'any', {required = true} = {}) {
  if (f === undefined || f === null) return required ? [`${path}: missing (give a value with its source, or null with missingReason)`] : [];
  if (!obj(f)) return [`${path}: a fact {value, kind, source, asOf} is required`];
  const p = [];
  if (f.value === null) { if (!f.missingReason) p.push(`${path}: a null value states missingReason (a missing value is never 0)`); return p; }
  if (!FACT_KINDS.includes(f.kind)) p.push(`${path}.kind: one of ${FACT_KINDS.join(', ')}`);
  if (!f.source || typeof f.source !== 'string') p.push(`${path}.source: required`);
  if (!isoDate(f.asOf)) p.push(`${path}.asOf: ISO date required`);
  if (type === 'int' && !(Number.isInteger(f.value) && f.value >= 0)) p.push(`${path}: whole number ≥ 0 required`);
  if (type === 'money' && !(typeof f.value === 'number' && Number.isFinite(f.value) && f.value >= 0)) p.push(`${path}: amount ≥ 0 required`);
  if (type === 'date' && !isoDate(f.value)) p.push(`${path}: ISO date required`);
  if (type === 'bool' && typeof f.value !== 'boolean') p.push(`${path}: true or false required`);
  if (f.uncertainty !== undefined) {
    const u = f.uncertainty;
    if (!obj(u) || typeof u.low !== 'number' || typeof u.high !== 'number' || u.low > u.high || !u.basis) p.push(`${path}.uncertainty: {low, high, basis} with low ≤ high`);
    else if (typeof f.value === 'number' && (f.value < u.low || f.value > u.high)) p.push(`${path}: value outside its uncertainty range`);
  }
  if (f.verified !== undefined && typeof f.verified !== 'boolean') p.push(`${path}.verified: true or false`);
  return p;
}
export const known = f => !!f && f.value !== null && f.value !== undefined;

/** Problems of a whole workspace ([] = valid). Structural only: eligibility and actionability are evaluated separately. */
export function validateWorkspace(ws) {
  const p = [];
  if (!obj(ws) || ws.schema !== WORKSPACE_SCHEMA) return [`schema: ${WORKSPACE_SCHEMA} required`];
  if (ws.contractVersion !== CONTRACT_VERSION) p.push(`contractVersion ${ws.contractVersion} is not supported (expected ${CONTRACT_VERSION})`);
  if (!CLASSIFICATIONS.includes(ws.classification)) p.push('classification: private or hypothetical required');
  if (ws.classification === 'hypothetical' && !/HYPOTHETICAL/.test(ws.notice ?? '')) p.push('a hypothetical workspace carries a notice containing "HYPOTHETICAL"');
  if (!isoDate(ws.asOf)) p.push('asOf: ISO date required');
  if (!/^[A-Z]{3}$/.test(ws.currency ?? '')) p.push('currency: ISO 4217 code required');
  // player
  const pl = ws.player ?? {};
  if (!pl.ref || !/^[A-Za-z0-9_-]{1,40}$/.test(pl.ref)) p.push('player.ref: an opaque local reference (letters, digits, - or _) is required');
  if (!['ATP', 'WTA'].includes(pl.tour)) p.push('player.tour: ATP or WTA');
  p.push(...factProblems(pl.currentRanking?.rank, 'player.currentRanking.rank', 'int'), ...factProblems(pl.currentRanking?.points, 'player.currentRanking.points', 'int'));
  const pr = pl.protectedRanking;
  if (!obj(pr) || !PR_STATUSES.includes(pr.status)) p.push(`player.protectedRanking.status: one of ${PR_STATUSES.join(', ')}`);
  else if (pr.status !== 'none') {
    p.push(...factProblems(pr.rank, 'player.protectedRanking.rank', 'int'), ...factProblems(pr.usesTotal, 'player.protectedRanking.usesTotal', 'int'), ...factProblems(pr.usesRemaining, 'player.protectedRanking.usesRemaining', 'int'),
      ...factProblems(pr.validUntil, 'player.protectedRanking.validUntil', 'date'));
    if (!obj(pr.approval)) p.push('player.protectedRanking.approval: {reference, approvedOn, verified, source} required');
    else { if (typeof pr.approval.verified !== 'boolean') p.push('player.protectedRanking.approval.verified: true or false'); if (pr.status === 'approved' && !isoDate(pr.approval.approvedOn)) p.push('player.protectedRanking.approval.approvedOn: ISO date required when approved'); }
    if (!pr.regulation) p.push('player.protectedRanking.regulation: the regulation id@version it is granted under');
    if (known(pr.usesRemaining) && known(pr.usesTotal) && pr.usesRemaining.value > pr.usesTotal.value) p.push('player.protectedRanking: more uses remaining than granted');
  }
  // regulations
  const regs = new Map();
  for (const [i, r] of (ws.regulations ?? []).entries()) {
    const k = `${r.id}@${r.version}`;
    if (!r.id || !r.version || !r.source || !isoDate(r.effectiveFrom) || typeof r.verified !== 'boolean') p.push(`regulations[${i}]: id, version, source, effectiveFrom and verified are required`);
    if (r.verified && (!r.verifiedBy || !isoDate(r.verifiedOn))) p.push(`regulations[${i}]: a verified regulation names who verified it and when`);
    if (regs.has(k)) p.push(`regulations[${i}]: ${k} listed twice`); regs.set(k, r);
  }
  if (pr && pr.status !== 'none' && pr.regulation && !regs.has(pr.regulation)) p.push(`player.protectedRanking.regulation ${pr.regulation} is not in regulations`);
  // window and calendar
  if (!isMonday(ws.window?.startWeek)) p.push('window.startWeek: a Monday (ISO date) is required');
  const weeks = isMonday(ws.window?.startWeek) ? windowWeeks(ws) : [], tids = new Set();
  for (const [i, t] of (ws.calendar ?? []).entries()) {
    const q = `calendar[${i}] ${t.id}`;
    if (!ID.test(t.id ?? '') || tids.has(t.id)) p.push(`${q}: unique stable id required`); tids.add(t.id);
    if (!t.name || !t.category || !['hard', 'clay', 'grass', 'carpet'].includes(t.surface) || !t.country) p.push(`${q}: name, category, surface and country required`);
    if (!weeks.some(w => w.start === t.weekStart)) p.push(`${q}: weekStart must be one of the six planning weeks`);
    for (const d of ['mainDraw', 'qualifying']) p.push(...factProblems(t.deadlines?.[d], `${q}.deadlines.${d}`, 'date'));
    for (const c of ['mainDraw', 'qualifying']) p.push(...factProblems(t.cutoffs?.[c], `${q}.cutoffs.${c}`, 'int'));
    if (t.pointsTable !== undefined) { if (!obj(t.pointsTable) || !obj(t.pointsTable.points) || !t.pointsTable.regulation) p.push(`${q}.pointsTable: {points: {round: n}, regulation}`); else if (!regs.has(t.pointsTable.regulation)) p.push(`${q}.pointsTable.regulation ${t.pointsTable.regulation} is not in regulations`); }
    for (const [j, e] of (t.expenses ?? []).entries()) {
      if (!EXPENSE_CATEGORIES.includes(e.category) || !e.id || !e.label) p.push(`${q}.expenses[${j}]: id, label and category (${EXPENSE_CATEGORIES.join(', ')}) required`);
      p.push(...factProblems(e.amount, `${q}.expenses[${j}].amount`, 'money'));
    }
  }
  // points ledger
  for (const [i, e] of (ws.pointsLedger ?? []).entries()) {
    if (!e.id || !e.event || !isoDate(e.earnedOn) || !Number.isInteger(e.points) || e.points < 0 || !e.source) p.push(`pointsLedger[${i}]: id, event, earnedOn, points (whole ≥ 0) and source required`);
    p.push(...factProblems(e.expiresOn, `pointsLedger[${i}].expiresOn`, 'date'));
  }
  // budget (reuses the LANOVA Finance plan for monthly cash; see finance-adapter.js)
  const b = ws.budget ?? {};
  p.push(...factProblems(b.openingCash, 'budget.openingCash', 'money'), ...factProblems(b.minimumReserve, 'budget.minimumReserve', 'money'));
  if (!/^\d{4}-\d{2}$/.test(b.startMonth ?? '')) p.push('budget.startMonth: YYYY-MM required');
  if (!Array.isArray(b.baseLines)) p.push('budget.baseLines: the player\'s 12-month base budget lines are required (LANOVA Finance line format)');
  for (const [k, v] of Object.entries(b.allocations ?? {})) { if (!EXPENSE_CATEGORIES.includes(k)) p.push(`budget.allocations.${k}: unknown category`); p.push(...factProblems(v, `budget.allocations.${k}`, 'money')); }
  // constraints
  const c = ws.constraints ?? {};
  for (const k of ['maxTournaments', 'maxConsecutiveTournamentWeeks', 'minRestWeeks', 'maxCountryChanges']) if (c[k] !== undefined && c[k] !== null) p.push(...factProblems(c[k], `constraints.${k}`, 'int'));
  for (const d of c.unavailableWeeks ?? []) if (!weeks.some(w => w.start === d)) p.push(`constraints.unavailableWeeks: ${d} is not a planning week`);
  // scenarios
  const sids = new Set();
  for (const [i, s] of (ws.scenarios ?? []).entries()) {
    const q = `scenarios[${i}] ${s.id}`;
    if (!ID.test(s.id ?? '') || sids.has(s.id)) p.push(`${q}: unique id required`); sids.add(s.id);
    if (!Array.isArray(s.weeks) || s.weeks.length !== WINDOW_WEEKS) { p.push(`${q}: exactly ${WINDOW_WEEKS} weeks`); continue; }
    s.weeks.forEach((w, k) => {
      if (w.week !== k + 1) p.push(`${q} week ${k + 1}: weeks in order`);
      if (w.tournament === null) { if (w.route !== null) p.push(`${q} week ${k + 1}: a rest week has no entry route`); return; }
      const t = (ws.calendar ?? []).find(x => x.id === w.tournament);
      if (!t) p.push(`${q} week ${k + 1}: unknown tournament ${w.tournament}`);
      else if (weeks[k] && t.weekStart !== weeks[k].start) p.push(`${q} week ${k + 1}: ${t.id} is not played that week`);
      if (!ROUTES.includes(w.route)) p.push(`${q} week ${k + 1}: route one of ${ROUTES.join(', ')}`);
    });
  }
  if (!Array.isArray(ws.history)) p.push('history: list required (may be empty)');
  return p;
}
