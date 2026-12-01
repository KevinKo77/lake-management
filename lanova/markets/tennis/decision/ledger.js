/**
 * Ranking-point expiration ledger — deterministic bookkeeping only.
 *
 * Each ledger entry is a result that currently counts (event, date earned, points, expiry date as a Fact). The ledger
 * says which points drop in each of the six planning weeks and how many points each tournament awards per round
 * (from its points table, valid only under a verified regulation).
 *
 * It does NOT compute a projected ranking or a projected points total: ranking rules (best-N results, mandatory
 * events, replacement of a dropping result) are regulatory and the projection belongs to a validated model connected
 * through engine-interface.js. An expiry that is not observed or verified is reported as such.
 */
import {known, windowWeeks} from './contracts.js';

export function expirySchedule(ws) {
  const weeks = windowWeeks(ws), entries = ws.pointsLedger ?? [];
  const firm = e => known(e.expiresOn) && (e.expiresOn.kind === 'observed' || e.expiresOn.verified === true);
  const unknown = entries.filter(e => !known(e.expiresOn)).map(e => ({id: e.id, event: e.event, points: e.points, reason: e.expiresOn?.missingReason ?? 'expiry not given'}));
  const byWeek = weeks.map(w => {
    const drop = entries.filter(e => known(e.expiresOn) && e.expiresOn.value >= w.start && e.expiresOn.value <= w.end);
    return {week: w.week, start: w.start, entries: drop.map(e => ({id: e.id, event: e.event, points: e.points, expiresOn: e.expiresOn.value, firm: firm(e)})), points: drop.reduce((s, e) => s + e.points, 0), allFirm: drop.every(firm)};
  });
  const cumulative = []; byWeek.reduce((s, w) => { cumulative.push(s + w.points); return s + w.points; }, 0);
  return {weeks: byWeek.map((w, i) => ({...w, cumulativeDropping: cumulative[i]})), unknownExpiry: unknown,
    ledgerPoints: entries.reduce((s, e) => s + e.points, 0), currentPoints: ws.player.currentRanking.points,
    reconciles: known(ws.player.currentRanking.points) ? entries.reduce((s, e) => s + e.points, 0) === ws.player.currentRanking.points.value : null,
    note: 'Points that drop from the ledger in each week. Not a ranking projection: replacement and best-N rules are applied only by a validated model.'};
}

/** Points available per round at a tournament, from its points table — only under a verified regulation. */
export function pointsAtStake(ws, t) {
  if (!t.pointsTable) return {status: 'unavailable', reason: 'no points table for this tournament'};
  const r = (ws.regulations ?? []).find(x => `${x.id}@${x.version}` === t.pointsTable.regulation);
  if (!r?.verified) return {status: 'blocked', reason: `points table under ${t.pointsTable.regulation}, which is not verified`, rounds: t.pointsTable.points};
  return {status: 'available', regulation: t.pointsTable.regulation, rounds: t.pointsTable.points};
}
