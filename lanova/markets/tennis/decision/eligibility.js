/**
 * Entry options and eligibility — FAIL CLOSED, deterministic, no probability.
 *
 * For each tournament of the calendar and each entry route, a status:
 *   eligible    every condition is met by the inputs (rank within the cut-off, deadline not passed, uses left…);
 *   ineligible  a condition is certainly not met (deadline passed, rank outside the whole cut-off range…);
 *   uncertain   the outcome depends on an input that is a projection or a range (expected cut-off) or on a third
 *               party's decision (wildcard, alternate list) — it is not a recommendation either way;
 *   blocked     a required input is missing or unverified (regulation, protected-ranking approval, uses, validity):
 *               nothing actionable may be derived from it.
 * `actionable` is true only for an eligible option whose every input is observed or verified. Protected-ranking rules
 * are never hard-coded: they come from the workspace's regulation, which must be marked verified.
 */
import {known, windowWeeks} from './contracts.js';

const reg = (ws, key) => (ws.regulations ?? []).find(r => `${r.id}@${r.version}` === key) ?? null;

/** rank vs cut-off (a player is in when rank ≤ cut-off). Returns {status, reason, firm}. */
function vsCutoff(rank, cutoff, label) {
  if (!known(cutoff)) return {status: 'uncertain', reason: `${label} cut-off unknown (${cutoff?.missingReason ?? 'not given'})`, firm: false};
  const firm = cutoff.kind === 'observed', lo = cutoff.uncertainty?.low ?? cutoff.value, hi = cutoff.uncertainty?.high ?? cutoff.value;
  if (rank <= lo) return {status: 'eligible', reason: `rank ${rank} within the ${label} cut-off ${firm ? cutoff.value : `${lo}–${hi} (${cutoff.kind})`}`, firm};
  if (rank > hi) return {status: 'ineligible', reason: `rank ${rank} outside the ${label} cut-off ${firm ? cutoff.value : `${lo}–${hi} (${cutoff.kind})`}`, firm};
  return {status: 'uncertain', reason: `rank ${rank} inside the expected ${label} cut-off range ${lo}–${hi} (${cutoff.kind}): depends on the entry list`, firm: false};
}
function deadline(ws, f, label) {
  if (!known(f)) return {status: 'uncertain', reason: `${label} entry deadline unknown`, firm: false};
  if (ws.asOf > f.value) return {status: 'ineligible', reason: `${label} entry deadline ${f.value} has passed (as of ${ws.asOf})`, firm: true};
  return {status: 'eligible', reason: `${label} entry deadline ${f.value} (${Math.round((Date.parse(f.value) - Date.parse(ws.asOf)) / 864e5)} day(s) left)`, firm: f.kind === 'observed' || f.verified === true, deadline: f.value};
}
const combine = parts => {
  const order = ['blocked', 'ineligible', 'uncertain', 'eligible'], status = order.find(s => parts.some(x => x.status === s)) ?? 'eligible';
  return {status, reasons: parts.map(x => `${x.status}: ${x.reason}`), firm: parts.every(x => x.firm)};
};

/** Protected-ranking checks (shared by entry evaluation and scenario use counting). */
export function protectedRankingChecks(ws, tournament) {
  const pr = ws.player.protectedRanking, out = [];
  if (!pr || pr.status === 'none') return [{status: 'ineligible', reason: 'no protected ranking', firm: true}];
  if (pr.status !== 'approved') out.push({status: pr.status === 'requested' ? 'blocked' : 'ineligible', reason: `protected ranking ${pr.status}, not approved`, firm: pr.status !== 'requested'});
  if (!pr.approval?.verified) out.push({status: 'blocked', reason: 'protected-ranking approval not verified (approval document not checked)', firm: false});
  const r = reg(ws, pr.regulation);
  if (!r) out.push({status: 'blocked', reason: `regulation ${pr.regulation} not provided`, firm: false});
  else if (!r.verified) out.push({status: 'blocked', reason: `regulation ${pr.regulation} not verified`, firm: false});
  if (!known(pr.usesRemaining) || !known(pr.rank) || !known(pr.validUntil)) out.push({status: 'blocked', reason: 'protected rank, remaining uses or validity missing', firm: false});
  else {
    if (pr.usesRemaining.kind !== 'observed' && !pr.usesRemaining.verified) out.push({status: 'blocked', reason: 'remaining uses not observed or verified', firm: false});
    if (pr.usesRemaining.value < 1) out.push({status: 'ineligible', reason: 'no protected-ranking use left', firm: true});
    if (tournament && pr.validUntil.value < tournament.weekStart) out.push({status: 'ineligible', reason: `protected ranking valid until ${pr.validUntil.value}, before the tournament week ${tournament.weekStart}`, firm: true});
  }
  const cats = r?.verified ? r.parameters?.protectedRanking?.eligibleCategories : null;
  if (tournament && Array.isArray(cats) && !cats.includes(tournament.category)) out.push({status: 'ineligible', reason: `category ${tournament.category} not covered by protected ranking under ${pr.regulation}`, firm: true});
  if (tournament && r?.verified && !Array.isArray(cats)) out.push({status: 'blocked', reason: `${pr.regulation} gives no eligible categories for protected ranking`, firm: false});
  return out.length ? out : [{status: 'eligible', reason: `approved protected rank ${pr.rank.value}, ${pr.usesRemaining.value} use(s) left, valid until ${pr.validUntil.value}`, firm: true}];
}

/** Every entry option of one tournament. */
export function entryOptions(ws, t) {
  const rank = ws.player.currentRanking.rank, rankOk = known(rank), opts = [];
  const rankPart = label => (rankOk ? [] : [{status: 'blocked', reason: `current rank missing (${rank?.missingReason ?? ''})`, firm: false}]);
  const md = deadline(ws, t.deadlines?.mainDraw, 'main-draw'), q = deadline(ws, t.deadlines?.qualifying, 'qualifying');
  opts.push({route: 'main-draw-direct', ...combine([md, ...rankPart(), ...(rankOk ? [vsCutoff(rank.value, t.cutoffs?.mainDraw, 'main-draw')] : [])])});
  opts.push({route: 'qualifying', ...combine([q, ...rankPart(), ...(rankOk ? [vsCutoff(rank.value, t.cutoffs?.qualifying, 'qualifying')] : [])])});
  const prChecks = protectedRankingChecks(ws, t), prOk = prChecks.every(x => x.status === 'eligible');
  opts.push({route: 'protected-ranking', ...combine([md, ...prChecks, ...(prOk ? [vsCutoff(ws.player.protectedRanking.rank.value, t.cutoffs?.mainDraw, 'main-draw (protected rank)')] : [])])});
  opts.push({route: 'wildcard', ...combine([{status: 'uncertain', reason: 'wildcards are granted at the organiser\'s discretion', firm: false}])});
  opts.push({route: 'alternate', ...combine([md, {status: 'uncertain', reason: 'depends on withdrawals after the entry list', firm: false}])});
  return opts.map(o => ({...o, tournament: t.id, actionable: o.status === 'eligible' && o.firm && ws.classification === 'private'}));
}

/** The whole calendar: {tournamentId: [options]} plus the deadlines falling in the next six weeks. */
export function calendarOptions(ws) {
  const out = {}; for (const t of ws.calendar ?? []) out[t.id] = entryOptions(ws, t);
  const deadlines = (ws.calendar ?? []).flatMap(t => ['mainDraw', 'qualifying'].filter(k => known(t.deadlines?.[k])).map(k => ({tournament: t.id, kind: k, date: t.deadlines[k].value, passed: ws.asOf > t.deadlines[k].value}))).sort((a, b) => a.date.localeCompare(b.date));
  return {options: out, deadlines, weeks: windowWeeks(ws)};
}
