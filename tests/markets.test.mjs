// LANOVA Markets V1 — data architecture, source registry, published data, standings, financial gate, feed, contract.
// No network. Facts checked against independent knowledge where stated.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {checkRegistry, validateDatapoint, unavailable, NATURES} from '../lanova/markets/schema.js';
import {computeTable} from '../lanova/markets/standings.js';
import {clubContext, validateContext, financeReferences, datapoints} from '../lanova/markets/contract.js';
import {checkMarkets} from '../scripts/markets/check_markets.mjs';

const D = 'lanova/markets/data', J = f => JSON.parse(readFileSync(`${D}/${f}`, 'utf8'));
const REG = J('source-registry.json'), SRC = checkRegistry(REG), CLUBS = J('clubs.cc-by-sa.json'), ST = J('standings.cc-by-sa.json'), FIN = J('financials.json'), FEED = J('feed.json'), COV = J('coverage.json');
const IN = J('inputs/ofb-results-2012-2027.cc-by-sa.json'), ES = JSON.parse(readFileSync('lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json', 'utf8'));
const IX = Object.fromEntries(IN.columns.map((c, i) => [c, i])), col = (m, c) => m[IX[c]], WPEV = J('inputs/wikipedia-results-evidence.json');
const table = (c, s) => ST.tables.find(t => t.competition === c && t.season === s), row = (t, name) => t.rows.find(r => r.name.startsWith(name));
const read = '2026-11-30', good = {metric: 'x', value: 1, unit: 'count', nature: 'OBSERVED', quality: 'SINGLE_SOURCE', period: {label: '2025/26'}, updated: {read}, source: {id: 'ofb-data-1.24.6', ref: 'r'},
  evidence: {document: {id: 'doc', path: 'lanova/markets/data/inputs/x.json', sha256: '0'.repeat(64)}, locator: {matchId: 1}, transformation: 'copied'}};

test('source registry: verified sources carry licence, evidence, review date and public-display; others publish nothing', () => {
  assert.equal(REG.sources.length, 14);
  for (const s of REG.sources) {
    if (s.rights.status === 'verified') { assert.ok(s.licence && s.rights.evidence && s.rights.reviewedOn && s.rights.permittedUses.includes('public-display'), s.id); }
    else assert.deepEqual(s.rights.permittedUses, [], `${s.id} has no permitted use`);
  }
  assert.deepEqual(REG.sources.filter(s => s.rights.status === 'verified').map(s => s.id).sort(), ['lanova-spain-data-v1', 'ofb-data-1.24.6', 'wikidata', 'wikipedia-en-season-pages']);
  for (const id of ['it-club-annual-accounts', 'de-unternehmensregister']) assert.equal(SRC.get(id).rights.status, 'pending-review', `${id}: no financial data before a rights review`);
  for (const id of ['transfermarkt', 'deloitte-money-league', 'api-football']) assert.equal(SRC.get(id).rights.status, 'excluded');
  assert.equal(SRC.get('openfootball-espana-2025-26-full').rights.status, 'blocked');
  assert.throws(() => checkRegistry({...REG, sources: [{...REG.sources[0], rights: {...REG.sources[0].rights, evidence: null}}]}), /verified source needs/);
});

test('data-point contract is fail closed: simulated values, unverified rights, money without basis and fake zeros are refused', () => {
  assert.deepEqual(validateDatapoint(good, SRC), []);
  assert.ok(!NATURES.includes('SIMULATED')); assert.match(validateDatapoint({...good, nature: 'SIMULATED'}, SRC)[0], /simulated values are never published/);
  assert.ok(validateDatapoint({...good, source: {id: 'companies-house-uk', ref: 'x'}}, SRC).some(p => /pending-review.*value refused/.test(p)));
  assert.ok(validateDatapoint({...good, source: {id: 'transfermarkt', ref: 'x'}}, SRC).some(p => /excluded/.test(p)));
  assert.ok(validateDatapoint({...good, source: {id: 'nowhere', ref: 'x'}}, SRC).some(p => /unknown source/.test(p)));
  const money = {...good, unit: 'money', value: 1e6}; assert.ok(validateDatapoint(money, SRC).some(p => /ISO currency/.test(p))); assert.ok(validateDatapoint({...money, currency: 'EUR'}, SRC).some(p => /accounting basis/.test(p)));
  assert.deepEqual(validateDatapoint({...money, currency: 'EUR', accountingBasis: 'Spanish GAAP, club SAD, fiscal year to 30 June'}, SRC), []);
  assert.ok(validateDatapoint({...good, nature: 'DERIVED'}, SRC).some(p => /formula/.test(p)));
  const u = unavailable({metric: 'revenue', unit: 'money', currency: 'EUR', period: {label: 'FY'}, reason: 'r', read});
  assert.deepEqual(validateDatapoint(u, SRC), []); assert.ok(validateDatapoint({...u, value: 0}, SRC).some(p => /never 0/.test(p))); assert.ok(validateDatapoint({...u, reason: ''}, SRC).some(p => /states why/.test(p)));
  assert.ok(validateDatapoint({...good, updated: {read: 'yesterday'}}, SRC).some(p => /ISO date/.test(p)));
  // Evidence: document (with SHA-256), record-level locator and transformation are each required for a value.
  assert.ok(validateDatapoint({...good, evidence: undefined}, SRC).some(p => /evidence\.document/.test(p)));
  assert.ok(validateDatapoint({...good, evidence: {...good.evidence, document: {id: 'doc', path: 'p'}}}, SRC).some(p => /sha256/.test(p)));
  assert.ok(validateDatapoint({...good, evidence: {...good.evidence, locator: {}}}, SRC).some(p => /locator/.test(p)));
  assert.ok(validateDatapoint({...good, evidence: {...good.evidence, transformation: ''}}, SRC).some(p => /transformation/.test(p)));
});

test('club directory: 124 clubs of 2026/27 (20 Premier League, 20 LaLiga, 22 LaLiga 2, 20 Serie A, 24 Championship, 18 Bundesliga); Spanish ids are the LANOVA registry ids', () => {
  const by = c => CLUBS.clubs.filter(x => x.competition === c);
  assert.deepEqual([CLUBS.clubs.length, by('en-premier-league').length, by('es-laliga').length, by('es-laliga-2').length, by('it-serie-a').length, by('en-championship').length, by('de-bundesliga').length], [124, 20, 20, 22, 20, 24, 18]);
  assert.equal(new Set(CLUBS.clubs.map(c => c.id)).size, 124); assert.equal(new Set(CLUBS.clubs.map(c => c.wikidataQid)).size, 124);
  assert.deepEqual(new Set([...by('es-laliga'), ...by('es-laliga-2')].map(c => c.id)), new Set(ES.clubs.map(c => c.id)));
  for (const c of [...by('es-laliga'), ...by('es-laliga-2')]) assert.equal(c.wikidataQid, ES.clubs.find(x => x.id === c.id).wikidataQid);
  // Premier League 2026/27 = the 20 clubs of the source's 2026/27 fixtures; a few identities checked independently.
  const epl = new Set(IN.matches.filter(m => col(m, 'competition') === 'en-premier-league' && col(m, 'season') === '2026/27').flatMap(m => [col(m, 'home'), col(m, 'away')]));
  assert.equal(epl.size, 20); assert.deepEqual(new Set(by('en-premier-league').map(c => c.aliases[0])), epl);
  assert.equal(CLUBS.clubs.find(c => c.id === 'en-arsenal').wikidataQid, 'Q9617'); assert.equal(CLUBS.clubs.find(c => c.id === 'en-liverpool').wikidataQid, 'Q1130849');
  assert.equal(CLUBS.clubs.find(c => c.id === 'es-malaga-cf').wikidataQid, 'Q8857');
  for (const c of CLUBS.clubs) { assert.deepEqual(validateDatapoint(c.identity, SRC), [], c.id); for (const f of Object.values(c.facts ?? {})) assert.deepEqual(validateDatapoint(f, SRC), [], `${c.id} ${f.metric}`); }
});

test('standings: computed from results; a complete season matches independently known official points (Premier League 2023/24 top three)', () => {
  const t = table('en-premier-league', '2023/24');
  assert.equal(t.status, 'complete'); assert.equal(t.matchesPlayed, 380); assert.equal(t.rows.length, 20);
  assert.deepEqual([row(t, 'Manchester City').points, row(t, 'Arsenal').points, row(t, 'Liverpool').points], [91, 89, 82]);
  assert.deepEqual([row(t, 'Manchester City').position, row(t, 'Arsenal').position, row(t, 'Liverpool').position], [1, 2, 3]);
  // Independent recount: every played match gives 3 points (decisive) or 2 (draw).
  const WSR = JSON.parse(readFileSync('lanova/markets/data/inputs/wikipedia-season-results.json', 'utf8')).pages;   // seasons absent from the release
  for (const tt of ST.tables.filter(x => x.status === 'complete')) {
    const gap = WSR.find(p => p.usable && p.competition === tt.competition && p.season === tt.season);
    const ms = gap ? gap.matches.map(m => [m.homeGoals, m.awayGoals]) : IN.matches.filter(m => col(m, 'competition') === tt.competition && col(m, 'season') === tt.season && col(m, 'homeGoals') !== null).map(m => [col(m, 'homeGoals'), col(m, 'awayGoals')]);
    const pts = ms.reduce((s, [h, a]) => s + (h === a ? 2 : 3), 0);
    // deductions applied (verified season revisions only) are the only difference from 3 / 2 points per match
    assert.equal(tt.rows.reduce((s, r) => s + r.points - (r.pointsAdjustment ?? 0), 0), pts, `${tt.competition} ${tt.season}`);
    assert.equal(tt.rows.reduce((s, r) => s + r.goalsFor, 0), tt.rows.reduce((s, r) => s + r.goalsAgainst, 0));
  }
  // Points deductions are not in the source: the caveat says so (Everton 2023/24 is a known case).
  assert.match(ST.caveat, /points deductions are not in the source/); assert.match(t.provenance.method, /sanctions and points deductions are not in the source/);
});

test('standings: LaLiga 2026/27 uses the approved LANOVA dataset (Málaga 13 played, 5 points; suspended fixture not counted); gaps stay gaps', () => {
  const t = table('es-laliga', '2026/27'); assert.equal(t.status, 'in-progress'); assert.equal(t.matchesPlayed, 129); assert.match(t.note, /1 suspended fixture/);
  const m = t.rows.find(r => r.club === 'es-malaga-cf'); assert.deepEqual([m.played, m.won, m.drawn, m.lost, m.goalsFor, m.goalsAgainst, m.points], [13, 0, 5, 8, 9, 24, 5]);
  assert.equal(t.provenance.source.id, 'lanova-spain-data-v1');
  const ll2 = table('es-laliga-2', '2026/27'); assert.equal(ll2.status, 'unavailable'); assert.deepEqual(ll2.rows, []); assert.equal(ll2.provenance.value, null);
  for (const s of ['2021/22', '2022/23', '2023/24']) assert.equal(table('es-laliga-2', s).status, 'unavailable');
  for (const s of ['2014/15', '2015/16', '2024/25', '2025/26']) { const x = table('es-laliga-2', s); assert.equal(x.status, 'incomplete-source'); assert.match(x.note, /not a final table/); }
  assert.equal(table('en-premier-league', '2026/27').status, 'in-progress');
  // LaLiga 2024/25: 10 results came from Wikipedia. Complete only if every one is confirmed by the archived revision;
  // otherwise they are excluded and the table says so (fail closed).
  const ll = IN.matches.filter(m => col(m, 'competition') === 'es-laliga' && col(m, 'season') === '2024/25' && col(m, 'resultOrigin') === 'wikipedia');
  const ok = ll.every(m => WPEV.rows.find(r => r.matchId === col(m, 'matchId'))?.agrees), t2425 = table('es-laliga', '2024/25');
  assert.equal(ll.length, 10);
  const epl = IN.matches.filter(m => col(m, 'competition') === 'en-premier-league' && col(m, 'resultOrigin') === 'wikipedia');
  assert.equal(epl.length, 59); assert.ok(epl.every(m => WPEV.rows.find(r => r.matchId === col(m, 'matchId'))?.agrees), 'all 59 Premier League 2026/27 results confirmed cell by cell');
  assert.equal(IN.matches.filter(m => col(m, 'competition') === 'es-laliga' && col(m, 'season') === '2026/27').length, 0, 'LaLiga 2026/27 comes from the approved Spain dataset only');
  if (ok) assert.equal(t2425.status, 'complete'); else { assert.equal(t2425.status, 'incomplete-source'); assert.match(t2425.note, /10 Wikipedia-sourced result\(s\) excluded: provenance not confirmed/); assert.equal(t2425.matchesPlayed, 370); }
  assert.deepEqual(COV.competitions.map(c => [c.competition, c.completeSeasons, c.seasons]), [['en-premier-league', 14, 15], ['es-laliga', ok ? 14 : 13, 15], ['es-laliga-2', 7, 15], ['it-serie-a', 14, 15], ['en-championship', 14, 15], ['de-bundesliga', 14, 15]]);
});

test('Premier League ranking rule: points, goal difference, goals scored; remaining ties are shared, never guessed', () => {
  const t = computeTable('points-gd-gf', ['A', 'B', 'C'], [{h: 'A', a: 'B', hg: 1, ag: 1}, {h: 'C', a: 'A', hg: 0, ag: 0}, {h: 'B', a: 'C', hg: 0, ag: 0}]);
  assert.deepEqual(t.rows.map(r => [r.team, r.position, r.sharedPositions]), [['A', 1, [1, 2]], ['B', 1, [1, 2]], ['C', 3, null]]);
  assert.equal(t.unresolved.length, 1);
  assert.throws(() => computeTable('unknown', [], []), /unknown ranking rule/);
});

test('financial profiles: no figure published until a rights-verified source exists — every value null with reason and pending sources', () => {
  assert.equal(FIN.clubs.length, 124);
  for (const c of FIN.clubs) for (const m of Object.values(c.metrics)) {
    assert.equal(m.value, null); assert.equal(m.nature, 'UNAVAILABLE'); assert.ok(m.reason && m.pendingSources.length);
    for (const s of m.pendingSources) assert.equal(SRC.get(s).rights.status, 'pending-review');
  }
  assert.deepEqual(FIN.clubs.find(c => c.club === 'en-arsenal').metrics.revenue.pendingSources, ['companies-house-uk']);
  assert.equal(FIN.clubs.find(c => c.club === 'en-arsenal').reportingCurrency, 'GBP'); assert.equal(FIN.clubs.find(c => c.club === 'es-malaga-cf').reportingCurrency, 'EUR');
  assert.ok(COV.competitions.every(c => c.financialCoverage.clubsWithReportedFigures === 0));
  assert.equal(FEED.items.length, 0); assert.match(FEED.status, /does not scrape/);
});

test('publication check and reproducibility: published files validate, hashes match, a tampered or unverified value is caught', () => {
  const r = checkMarkets(); assert.deepEqual(r.problems, []); assert.ok(r.datapoints > 700);
  assert.match(execFileSync('node', ['scripts/markets/build_markets.mjs', '--check']).toString(), /markets data reproduced exactly/);
  // Tamper in memory: a financial value from a pending source, and a file edited after the build (hash pinned by the policy).
  const FP = `${D}/financials.json`, FE = `${D}/feed.json`;
  const fin = structuredClone(FIN); Object.assign(fin.clubs[0].metrics.revenue, {value: 500e6, nature: 'REPORTED', quality: 'SINGLE_SOURCE', source: {id: 'companies-house-uk', ref: 'x'}, currency: 'GBP', accountingBasis: 'UK GAAP'});
  const bad = checkMarkets({read: p => (p === FP ? Buffer.from(JSON.stringify(fin)) : readFileSync(p))}).problems; assert.ok(bad.some(p => /financials\.json: SHA-256 differs from the policy/.test(p)));
  const feed = structuredClone(FEED); feed.items.push({id: 'n1', source: {id: 'transfermarkt'}});
  assert.ok(checkMarkets({read: p => (p === FE ? Buffer.from(JSON.stringify(feed)) : readFileSync(p))}).problems.some(p => /feed\.json: SHA-256 differs/.test(p)));
  // The detailed adversarial cases (coordinated rewrites of data, manifest and policy) are in tests/markets-gate.test.mjs.
});

test('integration contract: club context for Finance, Player Intelligence, Advantage Lab and the Decision Workspace', () => {
  const S = {clubs: CLUBS, standings: ST, financials: FIN}, ctx = clubContext('es-malaga-cf', S);
  assert.equal(ctx.schema, 'lanova-market-club-context-v1'); assert.deepEqual(validateContext(ctx, SRC), []);
  assert.equal(ctx.consumers.playerIntelligence.clubId, 'es-malaga-cf', 'same LANOVA club id as the Spain registry and Player Intelligence');
  assert.deepEqual(financeReferences(ctx), [], 'no reported money figure yet; Finance inputs are never filled');
  assert.equal(ctx.sporting.current.points, 5); assert.ok(ctx.sporting.history.length >= 10);
  assert.ok(datapoints(ctx).length > 10);
  const forged = structuredClone(ctx); forged.financial.metrics.revenue = {...forged.financial.metrics.revenue, value: 1, nature: 'SIMULATED'};
  assert.ok(validateContext(forged, SRC).some(e => /simulated/.test(e)));
  assert.throws(() => clubContext('xx-nobody', S), /unknown club/);
});
