/**
 * HYPOTHETICAL tennis decision workspace (deterministic). Invented player, rules, tournaments, deadlines, cut-offs,
 * costs and budget: no real person, rulebook or figure. Its regulation is deliberately NOT verified, so protected-
 * ranking entries and points tables stay blocked — the workspace demonstrates the fail-closed behaviour.
 * Usage (repo root): node tests/fixtures/tennis/make-workspace.mjs [--check]
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {WORKSPACE_SCHEMA, CONTRACT_VERSION, addDays} from '../../../lanova/markets/tennis/decision/contracts.js';

const OUT = 'tests/fixtures/tennis/workspace-hypothetical.json', AS_OF = '2026-11-30', START = '2027-01-04', SRC = 'HYPOTHETICAL demonstration input';
const F = (value, kind = 'assumption', extra = {}) => ({value, kind, source: SRC, asOf: AS_OF, ...extra});
const REG = 'hypothetical-tour-rules@0.1';
const TOURN = [
  ['hyp-coastal-250', 'Hypothetical Coastal 250', '250', 'hard', 'AAA', 0, 85, [70, 95], 210, [190, 230]],
  ['hyp-coastal-challenger', 'Hypothetical Coastal Challenger', 'challenger', 'hard', 'AAA', 0, 180, [160, 200], 320, [300, 340]],
  ['hyp-harbour-500', 'Hypothetical Harbour 500', '500', 'hard', 'BBB', 1, 45, [38, 52], 110, [100, 120]],
  ['hyp-harbour-challenger', 'Hypothetical Harbour Challenger', 'challenger', 'hard', 'BBB', 1, 175, [150, 190], 300, [280, 330]],
  ['hyp-major', 'Hypothetical Major', 'grand-slam', 'hard', 'BBB', 2, 104, [100, 108], 235, [230, 240]],
  ['hyp-indoor-250', 'Hypothetical Indoor 250', '250', 'hard', 'CCC', 4, 90, [80, 100], 220, [200, 240]],
  ['hyp-indoor-challenger', 'Hypothetical Indoor Challenger', 'challenger', 'hard', 'CCC', 4, 185, [170, 200], 330, [300, 350]],
  ['hyp-clay-250', 'Hypothetical Clay 250', '250', 'clay', 'DDD', 5, 95, [85, 110], 230, [210, 250]],
  ['hyp-clay-challenger', 'Hypothetical Clay Challenger', 'challenger', 'clay', 'DDD', 5, 190, [170, 210], 340, [310, 360]],
];
const PTS = {'250': {R32: 0, R16: 25, QF: 50, SF: 100, F: 165, W: 250}, '500': {R32: 0, R16: 50, QF: 100, SF: 200, F: 330, W: 500}, 'grand-slam': {R128: 10, R64: 50, R32: 100, R16: 200, QF: 400, SF: 800, F: 1300, W: 2000}, challenger: {R32: 0, R16: 8, QF: 16, SF: 35, F: 64, W: 100}};
const COST = {AAA: 3800, BBB: 2600, CCC: 3100, DDD: 2900};
const calendar = TOURN.map(([id, name, category, surface, country, wk, md, mdR, q, qR]) => {
  const weekStart = addDays(START, 7 * wk);
  return {id, name, category, surface, indoor: id.includes('indoor'), country, weekStart,
    deadlines: {mainDraw: F(id === 'hyp-coastal-250' ? '2026-11-24' : addDays(weekStart, -25), 'observed', {note: 'hypothetical'}), qualifying: F(addDays(weekStart, -4), 'observed')},
    cutoffs: {mainDraw: F(md, 'projection', {uncertainty: {low: mdR[0], high: mdR[1], basis: 'hypothetical range of past entry lists'}}), qualifying: F(q, 'projection', {uncertainty: {low: qR[0], high: qR[1], basis: 'hypothetical range'}})},
    pointsTable: {regulation: REG, points: PTS[category]},
    expenses: [{id: 'travel', label: 'Flights and transfers', category: 'travel', amount: F(category === 'grand-slam' ? 1800 : COST[country])},
      {id: 'hotel', label: 'Hotel (player and coach)', category: 'accommodation', amount: F(category === 'challenger' ? 700 : 1100)},
      {id: 'coach-travel', label: 'Coach travel days', category: 'coach', amount: F(900)}, {id: 'strings', label: 'Stringing', category: 'stringing', amount: F(180)}]};
});
const ws = {schema: WORKSPACE_SCHEMA, contractVersion: CONTRACT_VERSION, classification: 'hypothetical',
  notice: 'HYPOTHETICAL DEMONSTRATION — invented player, rules, tournaments and figures. Not a recommendation.', asOf: AS_OF, currency: 'EUR',
  player: {ref: 'HYP-001', tour: 'ATP', displayName: 'Hypothetical player',
    currentRanking: {rank: F(142, 'observed'), points: F(520, 'observed')},
    protectedRanking: {status: 'approved', rank: F(58, 'observed'), usesTotal: F(9, 'observed'), usesRemaining: F(6, 'observed'), validUntil: F('2027-06-30', 'observed'), regulation: REG,
      approval: {reference: 'HYP-PR-0001', approvedOn: '2026-10-15', verified: false, source: SRC}}},
  regulations: [{id: 'hypothetical-tour-rules', version: '0.1', title: 'Hypothetical tour rules (not a real rulebook)', source: SRC, effectiveFrom: '2026-01-01', verified: false,
    parameters: {protectedRanking: {eligibleCategories: ['250', '500', 'challenger', 'grand-slam']}}}],
  window: {startWeek: START, weeks: 6}, calendar,
  pointsLedger: [['l1', 'Hypothetical event 1', '2026-01-12', 90, '2027-01-11'], ['l2', 'Hypothetical event 2', '2026-01-19', 45, '2027-01-18'], ['l3', 'Hypothetical event 3', '2026-02-02', 100, '2027-02-01'],
    ['l4', 'Hypothetical event 4', '2026-03-02', 35, '2027-03-01'], ['l5', 'Hypothetical event 5', '2026-05-04', 125, '2027-05-03'], ['l6', 'Hypothetical event 6', '2026-08-03', 125, null]]
    .map(([id, event, earnedOn, points, exp]) => ({id, event, earnedOn, points, source: SRC, expiresOn: exp ? F(exp, 'observed') : {value: null, missingReason: 'not stated in the hypothetical ledger'}})),
  budget: {startMonth: '2027-01', openingCash: F(42000, 'observed'), minimumReserve: F(15000), allocations: {travel: F(12000), accommodation: F(5000), coach: F(4000), stringing: F(1000)},
    baseLines: [
      {id: 'coach-retainer', label: 'Coach retainer', category: 'payroll', values: Array(12).fill(4500), cashLagMonths: 0, kind: 'assumption', source: SRC, asOf: AS_OF},
      {id: 'fitness-physio', label: 'Fitness and physio', category: 'operating', values: Array(12).fill(1600), cashLagMonths: 0, kind: 'assumption', source: SRC, asOf: AS_OF},
      {id: 'sponsor', label: 'Racket and apparel sponsorship (contracted)', category: 'sponsorship', values: Array(12).fill(5000), cashLagMonths: 0, kind: 'observed', source: SRC, asOf: AS_OF}]},
  constraints: {maxTournaments: F(4), maxConsecutiveTournamentWeeks: F(3), minRestWeeks: F(2), maxCountryChanges: F(3), unavailableWeeks: [addDays(START, 21)]},
  scenarios: [
    {id: 'a-ordinary', label: 'A · Ordinary entries', weeks: [['hyp-coastal-challenger', 'main-draw-direct'], ['hyp-harbour-challenger', 'main-draw-direct'], ['hyp-major', 'qualifying'], [null, null], ['hyp-indoor-challenger', 'main-draw-direct'], [null, null]]},
    {id: 'b-protected', label: 'B · Protected ranking at tour level', weeks: [['hyp-coastal-250', 'protected-ranking'], ['hyp-harbour-500', 'protected-ranking'], ['hyp-major', 'protected-ranking'], [null, null], [null, null], ['hyp-clay-250', 'protected-ranking']]},
    {id: 'c-light', label: 'C · Lighter schedule', weeks: [[null, null], ['hyp-harbour-challenger', 'main-draw-direct'], ['hyp-major', 'qualifying'], [null, null], [null, null], ['hyp-clay-challenger', 'main-draw-direct']]},
  ].map(s => ({...s, weeks: s.weeks.map(([tournament, route], i) => ({week: i + 1, tournament, route}))})),
  history: []};
const text = JSON.stringify(ws, null, 1) + '\n';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) { let same = false; try { same = readFileSync(OUT, 'utf8') === text; } catch {} console.log(same ? 'hypothetical workspace reproduced exactly' : 'hypothetical workspace differs'); process.exit(same ? 0 : 1); }
  writeFileSync(OUT, text); console.log(`${OUT}: ${calendar.length} tournaments, ${ws.scenarios.length} scenarios`);
}
