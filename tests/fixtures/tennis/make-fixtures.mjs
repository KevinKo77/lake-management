/**
 * FICTIONAL tennis fixtures for development and tests (deterministic, seeded). Every player, tournament, result,
 * ranking and amount here is invented: no real person, event or figure. They exercise the contracts, the rights gate,
 * the profile, comparison and tournament views. They can never be published as Markets data (fixture: true).
 * Usage (repo root): node tests/fixtures/tennis/make-fixtures.mjs [--check]
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {TENNIS_SCHEMA, playerId} from '../../../lanova/markets/tennis/contracts.js';

const DIR = 'tests/fixtures/tennis', SRC = 'lanova-tennis-fixtures', RESTRICTED = 'fixture-restricted-source';
let seed = 20261130; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const doc = {id: 'fixture:tennis:v1', path: `${DIR}/make-fixtures.mjs`, sha256: createHash('sha256').update('lanova-tennis-fixtures-v1').digest('hex')};
const dp = (metric, value, extra = {}) => ({metric, value, unit: extra.unit ?? null, currency: extra.currency ?? null, ...(extra.accountingBasis ? {accountingBasis: extra.accountingBasis} : {}), nature: extra.nature ?? 'OBSERVED', quality: 'SINGLE_SOURCE',
  period: extra.period ?? {label: 'as of 2026-11-16', end: '2026-11-16'}, updated: {read: '2026-11-30'}, source: {id: extra.source ?? SRC, ref: `fictional fixture ${extra.ref ?? metric}`},
  evidence: {document: doc, locator: {fixture: extra.ref ?? metric}, transformation: 'generated (fictional)'}});
const NAMES = ['Aurel Fixture', 'Bastian Sample', 'Cyril Mock', 'Dario Testcase', 'Emil Placeholder', 'Felix Dummy', 'Gaspar Stub', 'Hugo Synthetic', 'Ivo Example', 'Jonas Fictive'];
const NAT = ['AAA', 'BBB', 'CCC', 'AAA', 'DDD', 'BBB', 'EEE', 'CCC', 'FFF', 'DDD'];   // fictional codes, not countries
const players = NAMES.map((name, i) => {
  const tourId = `Z${String.fromCharCode(65 + i)}${String(i + 10).padStart(2, '0')}`, id = playerId('ATP', tourId);
  const money = (k, v, period) => dp(k === 'ytd' ? 'prizeMoneyYtd' : 'prizeMoneyCareer', v, {unit: 'money', currency: 'USD', nature: 'REPORTED', period, ref: `${id} prize ${k}`, accountingBasis: 'fictional: gross prize money as a tour would publish it',
    ...(i === 9 ? {source: RESTRICTED} : {})});
  return {id, tour: 'ATP', tourId, name, wikidataQid: null, identity: dp('identity', `ATP:${tourId}`, {ref: `${id} identity`, ...(i === 9 ? {source: RESTRICTED} : {})}),
    birthDate: i === 7 ? {metric: 'birthDate', value: null, unit: null, currency: null, nature: 'UNAVAILABLE', quality: 'UNAVAILABLE', period: {label: 'as of 2026-11-16'}, updated: {read: '2026-11-30'}, reason: 'not in the fixture source (tests the unavailable state)', pendingSources: []}
      : dp('birthDate', `${1994 + (i % 9)}-${String(1 + (i * 5) % 12).padStart(2, '0')}-${String(3 + i * 2).padStart(2, '0')}`, {ref: `${id} birthDate`}),
    nationality: dp('nationality', NAT[i], {ref: `${id} nationality`, ...(i === 4 ? {source: RESTRICTED} : {})}),
    prizeMoney: {ytd: money('ytd', 250000 + Math.round(rnd() * 3000) * 1000, {label: '2026 year to date (as of 2026-11-16)', start: '2026-01-01', end: '2026-11-16'}), career: money('career', 1500000 + Math.round(rnd() * 20000) * 1000, {label: 'career to 2026-11-16', end: '2026-11-16'})}};
});
const TOURN = [
  {id: 'fixture-harbour-open', name: 'Fixture Harbour Open', category: '250', surface: 'hard', indoor: false, bestOf: 3, finalSetTieBreak: 7, city: 'Fictional City A', country: 'AAA', months: ['02', '02']},
  {id: 'fixture-red-clay-masters', name: 'Fixture Red Clay Masters', category: 'masters-1000', surface: 'clay', indoor: false, bestOf: 3, finalSetTieBreak: 7, city: 'Fictional City B', country: 'BBB', months: ['05', '05']},
  {id: 'fixture-lawn-major', name: 'Fixture Lawn Major', category: 'grand-slam', surface: 'grass', indoor: false, bestOf: 5, finalSetTieBreak: 10, city: 'Fictional City C', country: 'CCC', months: ['07', '07']},
  {id: 'fixture-indoor-cup', name: 'Fixture Indoor Cup', category: '500', surface: 'hard', indoor: true, bestOf: 3, finalSetTieBreak: 7, city: 'Fictional City D', country: 'DDD', months: ['10', '10']},
];
// a valid set won by the first player; tie-break when 7–6
const set = (decider, mtb) => { const r = rnd(); if (r < 0.15) { const lo = Math.floor(rnd() * 6); return [7, 6, decider && mtb === 10 ? [10, Math.min(8, lo + 3)] : [7, Math.min(5, lo)]]; } if (r < 0.3) return [7, 5]; return [6, Math.floor(rnd() * 5)]; };
function score(bestOf, mtb) {
  const need = bestOf === 5 ? 3 : 2, sets = []; let w = 0, l = 0;
  while (w < need) { const loseOne = l < need - 1 && rnd() < 0.35, decider = w + l === bestOf - 1, s = set(decider, mtb); if (loseOne) { sets.push([s[1], s[0], s[2] ? [s[2][1], s[2][0]] : undefined].filter(x => x !== undefined)); l++; } else { sets.push(s); w++; } }
  return sets;
}
const editions = [], matches = [], strength = Object.fromEntries(players.map((p, i) => [p.id, 10 - i + rnd() * 4]));
for (const season of [2025, 2026]) for (const t of TOURN) {
  const e = {id: `${t.id}-${season}`, season, start: `${season}-${t.months[0]}-10`, end: `${season}-${t.months[1]}-16`, surface: t.surface, indoor: t.indoor, bestOf: t.bestOf, finalSetTieBreak: t.finalSetTieBreak, drawSize: 8,
    prizeMoney: dp('editionPrizeMoney', {'250': 700000, '500': 2100000, 'masters-1000': 8000000, 'grand-slam': 50000000}[t.category], {unit: 'money', currency: 'USD', nature: 'REPORTED', period: {label: `${season} edition`, start: `${season}-${t.months[0]}-10`, end: `${season}-${t.months[1]}-16`}, ref: `${t.id}-${season} prize money`, accountingBasis: 'fictional: total prize money of the edition'})};
  editions.push({tournament: t, e});
  let draw = [...players].sort(() => rnd() - 0.5).slice(0, 8).map(p => p.id), day = 10;
  for (const round of ['QF', 'SF', 'F']) {
    const next = [];
    for (let i = 0; i < draw.length; i += 2) {
      const [a, b] = [draw[i], draw[i + 1]], aWins = rnd() * (strength[a] + strength[b]) < strength[a], [w, l] = aWins ? [a, b] : [b, a];
      const wo = round === 'QF' && rnd() < 0.05, ret = !wo && rnd() < 0.06, sc = wo ? [] : score(t.bestOf, t.finalSetTieBreak);
      if (ret) sc[sc.length - 1] = [Math.min(sc.at(-1)[0], 5), Math.min(sc.at(-1)[1], 4)];
      matches.push({id: `${e.id}-${round.toLowerCase()}-${i / 2 + 1}`, edition: e.id, round, date: `${season}-${t.months[0]}-${String(day + (round === 'SF' ? 3 : round === 'F' ? 6 : 0)).padStart(2, '0')}`, surface: t.surface, bestOf: t.bestOf, finalSetTieBreak: t.finalSetTieBreak,
        winner: w, loser: l, score: sc, completion: wo ? 'walkover' : ret ? 'retired' : 'completed'});
      next.push(w);
    }
    draw = next;
  }
}
// a retired match with an unfinished last set must stay below a won set count: drop the unfinished set's winner effect
for (const m of matches.filter(x => x.completion === 'retired')) { const need = m.bestOf === 5 ? 3 : 2; let w = 0; for (const s of m.score.slice(0, -1)) if (s[0] > s[1]) w++; if (w >= need) m.score = m.score.slice(0, need - 1).concat([[3, 2]]); }
const dates = ['2025-01-06', '2025-04-07', '2025-07-07', '2025-10-06', '2026-01-05', '2026-04-06', '2026-07-06', '2026-11-16'];
const rankings = dates.map((date, k) => {
  const pts = players.map(p => [p.id, Math.round(800 + strength[p.id] * 450 + rnd() * 1200 + k * 30)]).sort((a, b) => b[1] - a[1]);
  return {tour: 'ATP', date, entries: pts.map(([player, points], i) => ({player, rank: i + 1 + (i > 3 ? 7 : 0), points})), provenance: dp('ranking', `ATP ranking ${date} (fictional)`, {ref: `ranking ${date}`, period: {label: date, end: date}})};
});
const dataset = {schema: TENNIS_SCHEMA, fixture: true, notice: 'FICTIONAL TEST DATA — invented players, tournaments, results, rankings and amounts', asOf: '2026-11-16', sources: [SRC, RESTRICTED],
  players, tournaments: TOURN.map(t => ({id: t.id, name: t.name, category: t.category, city: t.city, country: t.country, editions: editions.filter(x => x.tournament === t).map(x => x.e)})),
  rankings, matches, matchesProvenance: dp('matches', `${matches.length} fictional results`, {ref: 'matches'})};
const registry = {schema: 'lanova-market-source-registry-v1', note: 'Fixture registry (tests only).', sources: [
  {id: SRC, name: 'LANOVA tennis fixtures (fictional)', provider: 'LANOVA (generated)', licence: 'CC0 1.0', accessedOn: '2026-11-30', content: 'fictional players, tournaments, results, rankings and amounts',
    rights: {status: 'verified', permittedUses: ['public-display', 'tests'], conditions: 'fictional; display only with the fixture notice', evidence: `${DIR}/make-fixtures.mjs`, reviewedOn: '2026-11-30'}},
  {id: RESTRICTED, name: 'Fixture source without publication rights', provider: 'LANOVA (generated)', licence: null, accessedOn: '2026-11-30', content: 'values that must be withheld (tests the rights gate)',
    rights: {status: 'pending-review', permittedUses: [], conditions: 'never displayed', evidence: 'test', reviewedOn: '2026-11-30'}}]};
const files = {[`${DIR}/dataset.json`]: JSON.stringify(dataset, null, 1) + '\n', [`${DIR}/source-registry.json`]: JSON.stringify(registry, null, 1) + '\n'};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) { const same = Object.entries(files).every(([p, t]) => { try { return readFileSync(p, 'utf8') === t; } catch { return false; } }); console.log(same ? 'fixtures reproduced exactly' : 'fixtures differ'); process.exit(same ? 0 : 1); }
  for (const [p, t] of Object.entries(files)) writeFileSync(p, t);
  console.log(`${players.length} fictional players, ${editions.length} editions, ${matches.length} matches, ${rankings.length} ranking snapshots`);
}
