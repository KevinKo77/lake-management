/**
 * Six-week planning scenarios: evaluation and comparison (deterministic; no probability, no optimisation).
 *
 * For each scenario: the eligibility of each chosen entry (eligibility.js), protected-ranking uses consumed against
 * those remaining, the player's travel and workload constraints, the points dropping in the window (ledger.js), points
 * at stake per round under verified points tables, and spending, budget allocation and cash reserve through the LANOVA
 * Finance engine (finance-adapter.js).
 * A scenario is ACTIONABLE only when the workspace is private (a real player), every chosen entry is eligible on
 * observed or verified inputs, no constraint is violated, the cash reserve holds and the Finance plan is complete.
 * Otherwise the reasons are listed and nothing is presented as a recommendation.
 */
import {known, windowWeeks, validateWorkspace, CONTRACT_VERSION} from './contracts.js';
import {entryOptions, protectedRankingChecks} from './eligibility.js';
import {expirySchedule, pointsAtStake} from './ledger.js';
import {cashMonitoring} from './finance-adapter.js';

const v = f => (known(f) ? f.value : null);

export function workloadChecks(ws, s) {
  const c = ws.constraints ?? {}, played = s.weeks.filter(w => w.tournament), out = [];
  let run = 0, maxRun = 0; for (const w of s.weeks) { run = w.tournament ? run + 1 : 0; maxRun = Math.max(maxRun, run); }
  const countries = played.map(w => ws.calendar.find(t => t.id === w.tournament).country);
  const changes = countries.slice(1).filter((x, i) => x !== countries[i]).length;
  const surfaces = played.map(w => ws.calendar.find(t => t.id === w.tournament).surface), surfaceChanges = surfaces.slice(1).filter((x, i) => x !== surfaces[i]).length;
  const weeks = windowWeeks(ws), blocked = s.weeks.filter((w, i) => w.tournament && (c.unavailableWeeks ?? []).includes(weeks[i].start)).map(w => w.week);
  const lim = (k, val, label) => { const l = v(c[k]); if (l === null) return; out.push({id: k, label, value: val, limit: l, violated: k === 'minRestWeeks' ? val < l : val > l}); };
  lim('maxTournaments', played.length, 'tournaments in the window'); lim('maxConsecutiveTournamentWeeks', maxRun, 'consecutive tournament weeks');
  lim('minRestWeeks', s.weeks.length - played.length, 'rest weeks'); lim('maxCountryChanges', changes, 'country changes between tournaments');
  if (blocked.length) out.push({id: 'unavailableWeeks', label: 'tournament in a week the player marked unavailable', value: blocked.join(', '), limit: 'none', violated: true});
  return {checks: out, summary: {tournaments: played.length, rest: s.weeks.length - played.length, longestRun: maxRun, countryChanges: changes, surfaceChanges}};
}

export function evaluateScenario(ws, s) {
  const reasons = [], weeks = windowWeeks(ws);
  const entries = s.weeks.map((w, i) => {
    if (!w.tournament) return {week: w.week, start: weeks[i].start, rest: true};
    const t = ws.calendar.find(x => x.id === w.tournament), opt = entryOptions(ws, t).find(o => o.route === w.route);
    if (opt.status !== 'eligible') reasons.push(`week ${w.week} ${t.name} (${w.route}): ${opt.status}`);
    else if (!opt.actionable) reasons.push(`week ${w.week} ${t.name} (${w.route}): eligible only on projected or unverified inputs`);
    return {week: w.week, start: weeks[i].start, tournament: t.id, name: t.name, surface: t.surface, category: t.category, route: w.route, eligibility: opt, pointsAtStake: pointsAtStake(ws, t)};
  });
  const prUsed = s.weeks.filter(w => w.route === 'protected-ranking').length, pr = ws.player.protectedRanking;
  const prUse = {used: prUsed, remaining: v(pr?.usesRemaining), after: v(pr?.usesRemaining) === null ? null : v(pr.usesRemaining) - prUsed};
  if (prUsed && (prUse.remaining === null || prUse.after < 0)) reasons.push(`protected ranking used ${prUsed} time(s), ${prUse.remaining ?? 'unknown'} left`);
  if (prUsed && protectedRankingChecks(ws, null).some(x => x.status !== 'eligible')) reasons.push('protected-ranking inputs are not verified');
  const workload = workloadChecks(ws, s); for (const c of workload.checks.filter(x => x.violated)) reasons.push(`constraint: ${c.label} ${c.value} (limit ${c.limit})`);
  const cash = cashMonitoring(ws, s);
  if (cash.status !== 'computed') reasons.push(`cash not computed: ${cash.problems[0]}${cash.problems.length > 1 ? ` (+${cash.problems.length - 1})` : ''}`);
  else if (cash.reserveBreached) reasons.push('cash falls below the minimum reserve');
  for (const a of cash.allocation.filter(x => x.over)) reasons.push(`budget: ${a.category} over its allocation`);
  if (ws.classification === 'hypothetical') reasons.unshift('HYPOTHETICAL demonstration: never actionable');
  return {scenario: s.id, label: s.label, contractVersion: CONTRACT_VERSION, entries, protectedRankingUse: prUse, workload, cash, points: expirySchedule(ws),
    actionable: reasons.length === 0, reasons,
    quantitative: {status: 'no validated model', note: 'Entry probabilities, round reach, ranking and prize-money projections come only from a validated model (engine-interface.js).'}};
}

/** Side-by-side comparison of every scenario (same inputs, same as-of date). Refuses an invalid workspace. */
export function compareScenarios(ws) {
  const problems = validateWorkspace(ws); if (problems.length) return {status: 'invalid workspace', problems};
  const rows = ws.scenarios.map(s => evaluateScenario(ws, s));
  return {status: 'compared', asOf: ws.asOf, classification: ws.classification, scenarios: rows.map(r => ({id: r.scenario, label: r.label, tournaments: r.workload.summary.tournaments, rest: r.workload.summary.rest,
    protectedRankingUsed: r.protectedRankingUse.used, eligible: r.entries.filter(e => !e.rest && e.eligibility.status === 'eligible').length, uncertain: r.entries.filter(e => !e.rest && e.eligibility.status === 'uncertain').length,
    blocked: r.entries.filter(e => !e.rest && ['blocked', 'ineligible'].includes(e.eligibility.status)).length, spend: r.cash.total, lowestCash: r.cash.lowestCash ?? null, headroom: r.cash.headroom ?? null,
    constraintViolations: r.workload.checks.filter(c => c.violated).length, actionable: r.actionable, reasons: r.reasons})), evaluations: rows};
}
