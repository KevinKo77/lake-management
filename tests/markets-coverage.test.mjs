// Football Coverage Expansion V1 — Serie A, EFL Championship, Bundesliga in Markets (124 clubs, six competitions).
// Facts marked "independent" are official final tables known independently of the release.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {computeTable, RULES} from '../lanova/markets/standings.js';
import {checkMarkets, POLICY} from '../scripts/markets/check_markets.mjs';
import {readSportsTable, seasonTables} from '../scripts/markets/wikipedia_season_tables.mjs';
import {readResultsMatrix, readOpenfootball, seasonResults} from '../scripts/markets/wikipedia_season_results.mjs';

const D = 'lanova/markets/data', J = f => JSON.parse(readFileSync(`${D}/${f}`, 'utf8'));
const CL = J('clubs.cc-by-sa.json'), ST = J('standings.cc-by-sa.json'), COV = J('coverage.json'), FIN = J('financials.json'), COMPS = J('competitions.json').competitions, IN = J('inputs/ofb-results-2012-2027.cc-by-sa.json'), WD = J('inputs/wikidata-clubs.cc0.json').entities;
const T = (c, s) => ST.tables.find(t => t.competition === c && t.season === s), row = (t, n) => t.rows.find(r => r.name.startsWith(n));
const NEW = ['it-serie-a', 'en-championship', 'de-bundesliga'];

test('registry: 62 additional clubs (20 Serie A, 24 Championship, 18 Bundesliga), stable unique ids, Wikidata identities checked', () => {
  const by = c => CL.clubs.filter(x => x.competition === c);
  assert.deepEqual(NEW.map(c => by(c).length), [20, 24, 18]); assert.equal(CL.clubs.length, 124);
  for (const c of NEW.flatMap(by)) {
    const comp = COMPS.find(x => x.id === c.competition);
    assert.match(c.id, new RegExp(`^${comp.idPrefix}-[a-z0-9-]+$`)); assert.match(c.wikidataQid, /^Q\d+$/);
    const w = WD[c.wikidataQid]; assert.ok(w, `${c.id}: Wikidata entity committed`);
    if (c.identity.quality === 'VERIFIED') assert.ok(w.instanceOf.some(x => ['Q476028', 'Q103229495'].includes(x)), c.id);
    if (c.officialName) assert.ok(w.officialNames.some(n => n.text === c.officialName), `${c.id}: official name is Wikidata P1448`);
    assert.ok(c.aliases.length >= 1 && c.facts && c.squad?.value === null && c.squad.nature === 'UNAVAILABLE');
  }
  // independent identities
  assert.equal(CL.clubs.find(c => c.name === 'Juventus FC')?.wikidataQid, 'Q1422'); assert.equal(CL.clubs.find(c => c.id === 'de-bayern-munich')?.wikidataQid, 'Q15789');
  assert.equal(CL.clubs.find(c => c.wikidataQid === 'Q15789').competition, 'de-bundesliga');
  // identity counts reported per competition equal the data
  for (const c of COV.competitions.filter(x => NEW.includes(x.competition))) assert.equal(c.identities.verified + c.identities.singleSource, c.clubs);
  // an English club keeps the same id across the Premier League and the Championship (same release title → same id)
  const en = CL.clubs.filter(c => c.id.startsWith('en-')); assert.equal(new Set(en.map(c => c.id)).size, en.length);
});

test('history: 2012/13–2026/27 complete in all three; Championship 2016/17 and 2017/18 from two agreeing sources; play-off matches excluded', () => {
  for (const c of NEW) assert.equal(ST.tables.filter(t => t.competition === c).length, 15);
  assert.deepEqual(['2016/17', '2017/18'].map(s => [T('en-championship', s).status, T('en-championship', s).matchesPlayed, T('en-championship', s).provenance.quality, T('en-championship', s).crossCheck.status]), [['complete', 552, 'VERIFIED', 'agrees'], ['complete', 552, 'VERIFIED', 'agrees']]);
  for (const [s, n, p] of [['2016/17', 'Newcastle United', 94], ['2017/18', 'Wolverhampton Wanderers', 99]]) { const r = T('en-championship', s).rows[0]; assert.ok(r.name.startsWith(n), r.name); assert.equal(r.points, p, `independent: ${s} champion's points`); }
  for (const s of ['2021/22', '2022/23', '2023/24', '2024/25', '2025/26']) { const t = T('en-championship', s); assert.equal(t.matchesPlayed, 552); assert.match(t.note, /5 play-off match\(es\) excluded/); }
  for (const [c, n] of [['it-serie-a', 380], ['de-bundesliga', 306]]) for (const t of ST.tables.filter(x => x.competition === c && x.status === 'complete')) assert.equal(t.matchesPlayed, n);
  assert.deepEqual(COV.competitions.filter(c => NEW.includes(c.competition)).map(c => [c.competition, c.completeSeasons, c.unavailableSeasons]), [['it-serie-a', 14, []], ['en-championship', 14, []], ['de-bundesliga', 14, []]]);
});

test('independent check: champions and points of known final tables', () => {
  const facts = [['it-serie-a', '2012/13', 'Juventus', 87], ['it-serie-a', '2023/24', 'Inter', 94], ['de-bundesliga', '2012/13', 'FC Bayern', 91], ['de-bundesliga', '2023/24', 'Bayer 04 Leverkusen', 90], ['en-championship', '2012/13', 'Cardiff City', 87], ['en-championship', '2023/24', 'Leicester City', 97]];
  for (const [c, s, n, p] of facts) { const t = T(c, s), r = t.rows[0]; assert.ok(r.name.startsWith(n), `${c} ${s}: ${r.name}`); assert.equal(r.points, p, `${c} ${s}`); assert.equal(r.position, 1); }
  assert.equal(row(T('en-championship', '2023/24'), 'Ipswich').points, 96);
  assert.deepEqual([row(T('de-bundesliga', '2023/24'), 'Bayer 04').lost, row(T('de-bundesliga', '2023/24'), 'Bayer 04').won], [0, 28], 'Leverkusen unbeaten');
});

test('points deductions: applied only from verified season revisions (Serie A 2012/13: Siena −6, Atalanta −2, Sampdoria −1, Torino −1)', () => {
  const t = T('it-serie-a', '2012/13');
  assert.deepEqual(Object.fromEntries(t.rows.filter(r => r.pointsAdjustment).map(r => [r.name, r.pointsAdjustment])), {'UC Sampdoria': -1, 'Atalanta BC': -2, 'Torino FC': -1, 'S.S. Robur Siena': -6});
  assert.equal(row(t, 'S.S. Robur Siena').points, 30); assert.match(t.provenance.evidence.adjustments.page, /2012–13 Serie A@\d+/);
  assert.equal(t.crossCheck.status, 'agrees'); assert.equal(t.crossCheck.rowsAgree, 20);
  // seasons without a verified revision say so; no adjustment is ever invented
  for (const tt of ST.tables.filter(x => NEW.includes(x.competition) && x.status !== 'unavailable')) {
    if (!tt.provenance.evidence?.adjustments) { assert.ok(tt.rows.every(r => !r.pointsAdjustment)); assert.match(tt.note, /points deductions not verified|no points adjustment/); }
  }
  // existing competitions are unchanged: no adjustments
  for (const tt of ST.tables.filter(x => !NEW.includes(x.competition))) assert.ok(tt.rows.every(r => !r.pointsAdjustment) && !tt.provenance.evidence?.adjustments);
});

test('ranking rules: FIGC uses head-to-head (as RFEF), DFL goal difference first then head-to-head, unresolved ties shared', () => {
  assert.deepEqual(COMPS.map(c => [c.id, c.rule]), [['en-premier-league', 'points-gd-gf'], ['es-laliga', 'rfef'], ['es-laliga-2', 'rfef'], ['it-serie-a', 'figc'], ['en-championship', 'points-gd-gf'], ['de-bundesliga', 'dfl']]);
  // A and B level on points; A won the head-to-head, B has the better goal difference.
  const fx = [{h: 'A', a: 'B', hg: 1, ag: 0}, {h: 'B', a: 'A', hg: 0, ag: 0}, {h: 'B', a: 'C', hg: 5, ag: 0}, {h: 'C', a: 'B', hg: 0, ag: 5}, {h: 'A', a: 'C', hg: 1, ag: 0}, {h: 'C', a: 'A', hg: 1, ag: 0}];   // A 7 pts GD +1, B 7 pts GD +9
  const order = r => computeTable(r, ['A', 'B', 'C'], fx).rows.map(x => x.team);
  assert.deepEqual(order('figc'), ['A', 'B', 'C'], 'FIGC: head-to-head first'); assert.deepEqual(order('dfl'), ['B', 'A', 'C'], 'DFL: goal difference first');
  // DFL: level on points, GD and goals → head-to-head away goals decide
  const fx2 = [{h: 'A', a: 'B', hg: 1, ag: 2}, {h: 'B', a: 'A', hg: 0, ag: 1}, {h: 'A', a: 'C', hg: 0, ag: 0}, {h: 'C', a: 'A', hg: 0, ag: 0}, {h: 'B', a: 'C', hg: 0, ag: 0}, {h: 'C', a: 'B', hg: 0, ag: 0}];
  const d = computeTable('dfl', ['A', 'B', 'C'], fx2); assert.deepEqual(d.rows.slice(0, 2).map(r => [r.team, r.decidedBy]), [['B', 'head-to-head away goals'], ['A', 'head-to-head away goals']]);
  const tie = computeTable('figc', ['A', 'B'], [{h: 'A', a: 'B', hg: 1, ag: 1}, {h: 'B', a: 'A', hg: 1, ag: 1}]);
  assert.deepEqual(tie.unresolved[0].positions, [1, 2]); assert.match(tie.rows[0].decidedBy, /drawing of lots or play-off/);
  assert.equal(computeTable('dfl', ['A', 'B'], [], {A: -3}).rows[1].points, -3, 'adjustments apply to every rule');
  // FIGC from 2022/23: two clubs level on points at the relegation boundary go to a play-off (not in the data) → shared
  const t2223 = T('it-serie-a', '2022/23'), ver = row(t2223, 'Hellas Verona'), spe = row(t2223, 'Spezia');
  assert.deepEqual([ver.points, spe.points, ver.sharedPositions, spe.sharedPositions], [31, 31, [17, 18], [17, 18]]); assert.equal(t2223.crossCheck.status, 'agrees');
  assert.ok(T('it-serie-a', '2012/13').rows.every(r => !/play-off match required/.test(r.decidedBy ?? '')), 'before 2022/23 head-to-head still decides');
  for (const r of ['figc', 'dfl']) assert.ok(RULES[r]);
});

test('promotions and relegations are derived from season membership, direction only where the data show it', () => {
  const m = T('en-championship', '2013/14').movements;
  assert.deepEqual(m.entered.filter(x => /premier-league/.test(x.from)).map(x => x.name.split(' ')[0]).sort(), ['Queens', 'Reading', 'Wigan']);
  assert.deepEqual(m.left.filter(x => /premier-league/.test(x.to)).map(x => x.name.split(' ')[0]).sort(), ['Cardiff', 'Crystal', 'Hull']);
  for (const c of NEW) { const mm = T(c, '2014/15').movements; assert.equal(mm.status, 'derived'); assert.equal(mm.entered.length, mm.left.length); }
  const b = T('en-championship', '2016/17').movements.entered.find(x => /Burton/.test(x.name)); assert.equal(b.from, 'lower division, not covered (promoted)'); assert.equal(b.wikidataQid, 'Q48929');
  assert.equal(T('en-championship', '2018/19').movements.status, 'derived');
  assert.ok(CL.historical.clubs.length > 0 && CL.historical.clubs.every(h => h.wikidataQid && h.seasons.length));
});

test('financial readiness: the 62 clubs use the existing financial schema, every value null, pending sources by country', () => {
  for (const c of FIN.clubs.filter(x => CL.clubs.find(y => y.id === x.club && NEW.includes(y.competition)))) {
    const country = CL.clubs.find(y => y.id === c.club).country;
    assert.equal(Object.keys(c.metrics).length, 7);
    for (const m of Object.values(c.metrics)) { assert.equal(m.value, null); assert.equal(m.domain, 'financial'); assert.deepEqual(m.pendingSources, country === 'IT' ? ['it-club-annual-accounts'] : country === 'DE' ? ['de-unternehmensregister'] : ['companies-house-uk']); }
    assert.equal(c.reportingCurrency, country === 'IT' || country === 'DE' ? 'EUR' : 'GBP');
  }
});

test('Wikipedia season tables reproduce from committed bytes; the parser reads explicit and generated tables', () => {
  assert.equal(seasonTables().text, readFileSync(`${D}/inputs/wikipedia-season-tables.json`, 'utf8'));
  const t = readSportsTable('{{#invoke:sports table|main|team_order=AAA, BBB\n|name_AAA=[[A F.C.|A]]|win_AAA=2|adjust_points_AAA=-3\n|name_BBB={{nowrap|[[B]]}}\n}}');
  assert.deepEqual(t.teams.map(x => [x.code, x.link, x.position, x.adjust]), [['AAA', 'A F.C.', 1, -3], ['BBB', 'B', 2, 0]]);
  const g = readSportsTable('{{#invoke:Sports table|main|auto_generate_standings=y\n|name_KÖL=[[1. FC Köln]]|adjust_points_KÖL=-1\n}}');
  assert.deepEqual(g.teams.map(x => [x.code, x.position, x.adjust]), [['KÖL', null, -1]]);
  const o = readSportsTable('{{#invoke:Sports table|main|team_order=ROT\n|name_ROT=[[R F.C.]]|startpoints_ROT=-3\n}}');   // older revisions of the module
  assert.deepEqual(o.teams.map(x => [x.code, x.adjust, x.adjustParam]), [['ROT', -3, 'startpoints']]);
});

test('second increment: every Wikipedia-sourced result confirmed (Bundesliga 2026/27 included), deductions known independently', () => {
  const ev = J('inputs/wikipedia-results-evidence.json'); assert.equal(ev.rows.length, 571); assert.ok(ev.rows.every(r => r.agrees));
  const bl = T('de-bundesliga', '2026/27'); assert.doesNotMatch(bl.note ?? '', /excluded: provenance not confirmed/); assert.ok(bl.matchesPlayed > 36);
  // independently known deductions (official decisions), each from its verified season revision
  for (const [c, s, n, p] of [['en-championship', '2014/15', 'Rotherham', -3], ['en-championship', '2018/19', 'Birmingham', -9], ['en-championship', '2019/20', 'Wigan', -12], ['en-championship', '2020/21', 'Sheffield Wednesday', -6], ['en-championship', '2021/22', 'Derby', -21], ['it-serie-a', '2014/15', 'Parma', -7]]) {
    const t = T(c, s), r = row(t, n); assert.equal(r?.pointsAdjustment, p, `${c} ${s} ${n}`); assert.ok(t.provenance.evidence.adjustments.items.some(a => a.points === p));
  }
  // a club linked through an old redirect (Palermo F.C. → Palermo FC, Wikidata Q2674) is matched, not guessed
  const pal = seasonTables().out.pages.find(p => p.competition === 'it-serie-a' && p.season === '2016/17');
  assert.ok(pal.usable); assert.match(pal.rows.find(r => r.code === 'PAL').matchedVia, /Wikidata Q2674/);
});

test('seasons absent from the release: read from the verified results matrix only when every club is identified (fail closed)', () => {
  const m = readResultsMatrix('{{#invoke:Sports results\n|team1=B&HA|team2=AAA\n|name_B&HA=[[Brighton & Hove Albion F.C.|Brighton]]\n|name_AAA=[[A F.C.]]\n|match_B&HA_AAA=[[x|2–1]]\n|match_AAA_B&HA=0–0<ref>r</ref>\n}}');
  assert.deepEqual(m.names, {'B&HA': 'Brighton & Hove Albion F.C.', AAA: 'A F.C.'}); assert.deepEqual(m.cells, {'B&HA_AAA': [2, 1], 'AAA_B&HA': [0, 0]});
  const sr = seasonResults().out; assert.equal(seasonResults().text, readFileSync(`${D}/inputs/wikipedia-season-results.json`, 'utf8'));
  assert.deepEqual(sr.pages.map(p => [p.competition, p.season]), [['en-championship', '2016/17'], ['en-championship', '2017/18']], 'only seasons the release does not hold');
  const ix = Object.fromEntries(IN.columns.map((c, i) => [c, i]));
  for (const p of sr.pages) assert.ok(!IN.matches.some(x => x[ix.competition] === p.competition && x[ix.season] === p.season));
  for (const p of sr.pages) { assert.ok(p.usable, p.problems.join('; ')); assert.equal(p.matches.length, 552); assert.equal(p.clubs.length, 24); }
  // the one club the release never lists (Burton Albion) is identified only through its Wikidata entity
  assert.match(sr.pages[0].clubs.find(c => c.code === 'BRT').matchedVia, /Wikidata Q48929.*a club the release does not list/);
  // without that entity the seasons are unusable (fail closed)
  const wd = J('inputs/wikidata-clubs.cc0.json'); delete wd.entities.Q48929;
  const t = seasonResults(p => (p.endsWith('wikidata-clubs.cc0.json') ? Buffer.from(JSON.stringify(wd)) : readFileSync(p))).out.pages;
  for (const p of t) { assert.equal(p.usable, false); assert.match(p.problems.join(' '), /Burton Albion F\.C\.\" is not identified/); }
});

test('second source for the gap seasons: openfootball (CC0, cross-check only) equals the Wikipedia matrix on all 1104 results; one difference makes the page unusable', () => {
  assert.deepEqual(readOpenfootball('Sat Aug 6\n  15:00  Birmingham City          0-0  Cardiff City\n         Blackburn Rovers         1-4 (0-3)  Norwich City\n'), [{home: 'Birmingham City', away: 'Cardiff City', hg: 0, ag: 0, line: 2}, {home: 'Blackburn Rovers', away: 'Norwich City', hg: 1, ag: 4, line: 3}]);
  for (const p of seasonResults().out.pages) assert.deepEqual([p.crossCheck.results, p.crossCheck.agree, p.crossCheck.differ.length, p.crossCheck.unmatched], [552, 552, 0, 0], p.season);
  const reg = J('source-registry.json').sources.find(s => s.id === 'openfootball-england-championship'); assert.equal(reg.rights.status, 'pending-review'); assert.deepEqual(reg.rights.permittedUses, []);
  // with every club identified, a single altered score in the second source (its recorded hash rewritten) is refused
  const F = 'lanova/markets/data/sources/openfootball/england/2016-17/2-championship.txt', R = 'lanova/markets/data/sources/openfootball/england/retrievals.json';
  const bad = readFileSync(F, 'utf8').replace('Fulham FC                1-0', 'Fulham FC                2-0'), log = JSON.parse(readFileSync(R, 'utf8'));
  log.files[0].sha256 = createHash('sha256').update(bad).digest('hex');
  const mods = {[F]: bad, [R]: JSON.stringify(log)};
  const pg = seasonResults(p => (p in mods ? Buffer.from(mods[p]) : readFileSync(p))).out.pages.find(p => p.season === '2016/17');
  assert.equal(pg.usable, false); assert.equal(pg.crossCheck.differ.length, 1); assert.match(pg.problems.join(' '), /second source disagrees: 1 different/);
});

// ------------------------------------------------------------------ adversarial (publication gate)
const sha = b => createHash('sha256').update(b).digest('hex'), S = o => JSON.stringify(o, null, 1) + '\n';
const coordinated = mods => { const pol = JSON.parse(readFileSync(POLICY, 'utf8')); for (const [p, t] of Object.entries(mods)) pol.artifacts[p] = sha(t); return {...mods, [POLICY]: S(pol)}; };
const run = mods => checkMarkets({read: p => (p in mods ? Buffer.from(mods[p]) : readFileSync(p))}).problems;

test('gate: an invented or altered points adjustment is refused even with every hash rewritten', () => {
  const st = J('standings.cc-by-sa.json'), t = st.tables.find(x => x.competition === 'it-serie-a' && x.season === '2012/13');
  t.provenance.evidence.adjustments.items[0].points = -10; t.rows.find(r => r.pointsAdjustment === -1).points -= 9;
  assert.ok(run(coordinated({[`${D}/standings.cc-by-sa.json`]: S(st)})).some(p => /points adjustments do not match the verified season revision/.test(p)));
  const st2 = J('standings.cc-by-sa.json'), t2 = st2.tables.find(x => x.competition === 'de-bundesliga' && x.season === '2012/13'), r0 = t2.rows[3];
  r0.points -= 3; r0.pointsAdjustment = -3;   // a deduction with no evidence at all
  assert.ok(run(coordinated({[`${D}/standings.cc-by-sa.json`]: S(st2)})).some(p => /recomputation/.test(p)));
  const st3 = J('standings.cc-by-sa.json'); delete st3.tables.find(x => x.competition === 'it-serie-a' && x.season === '2012/13').provenance.evidence.adjustments;   // dropping a verified deduction
  assert.ok(run(coordinated({[`${D}/standings.cc-by-sa.json`]: S(st3)})).some(p => /adjustments were not applied|recomputation/.test(p)));
});

test('gate: an identity relabelled VERIFIED without Wikidata confirmation is refused', () => {
  const cl = J('clubs.cc-by-sa.json'), c = cl.clubs.find(x => NEW.includes(x.competition) && x.identity.quality === 'SINGLE_SOURCE');
  assert.ok(c, 'at least one single-source identity exists'); c.identity.quality = 'VERIFIED';
  assert.ok(run(coordinated({[`${D}/clubs.cc-by-sa.json`]: S(cl)})).some(p => /identity marked VERIFIED but Wikidata does not confirm it/.test(p)));
});
