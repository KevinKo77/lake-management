// LANOVA Markets · Tennis — contracts, rights gate, ingestion and publication gate (fictional fixtures only).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkRegistry} from '../lanova/markets/schema.js';
import {setProblems, matchProblems, validateDataset, playerId, ageOn, rankingHistory, recordBySurface, participation, editionResults, scoreText} from '../lanova/markets/tennis/contracts.js';
import {publicView, availability, publicationProblems, gate} from '../lanova/markets/tennis/rights.js';
import {parseCsv, ingest, assertOutputAllowed} from '../scripts/markets/tennis/ingest.mjs';
import {build, OUT} from '../scripts/markets/tennis/build_tennis.mjs';
import {checkTennis} from '../scripts/markets/tennis/check_tennis.mjs';

const FX = JSON.parse(readFileSync('tests/fixtures/tennis/dataset.json', 'utf8')), FREG = checkRegistry(JSON.parse(readFileSync('tests/fixtures/tennis/source-registry.json', 'utf8')));
const TREG = checkRegistry(JSON.parse(readFileSync('lanova/markets/tennis/source-registry.json', 'utf8')));
const clone = o => JSON.parse(JSON.stringify(o));

test('sets: regular sets, tie-breaks, final-set match tie-break and advantage final set', () => {
  for (const s of [[6, 0], [6, 4], [4, 6], [7, 5], [7, 6, [7, 5]], [6, 7, [8, 10]], [7, 6, [12, 10]]]) assert.deepEqual(setProblems(s), [], JSON.stringify(s));
  for (const s of [[6, 5], [7, 4], [8, 6], [7, 6], [7, 6, [7, 6]], [7, 6, [9, 6]], [6, 4, [7, 5]]]) assert.ok(setProblems(s).length, JSON.stringify(s));
  assert.deepEqual(setProblems([7, 6, [10, 8]], {final: true, matchTieBreak: 10}), []); assert.ok(setProblems([7, 6, [7, 5]], {final: true, matchTieBreak: 10}).length);
  assert.deepEqual(setProblems([8, 6], {final: true, matchTieBreak: 0}), []); assert.ok(setProblems([7, 6, [7, 5]], {final: true, matchTieBreak: 0}).length, 'no tie-break in an advantage final set');
  assert.deepEqual(setProblems([3, 2], {unfinishedAllowed: true}), []);
});

test('matches: winner first, best of 3/5, retirements, walkovers', () => {
  const m = {id: 'x-1', edition: 'e', round: 'F', date: '2026-01-01', surface: 'hard', winner: 'a', loser: 'b', completion: 'completed', bestOf: 3, finalSetTieBreak: 7};
  assert.deepEqual(matchProblems({...m, score: [[6, 4], [3, 6], [7, 6, [7, 3]]]}), []);
  assert.ok(matchProblems({...m, score: [[4, 6], [3, 6]]}).some(x => /won 2 sets/.test(x)), 'scores are written from the winner');
  assert.ok(matchProblems({...m, score: [[6, 4], [6, 4], [6, 4]]}).some(x => /after the match was decided/.test(x)));
  assert.deepEqual(matchProblems({...m, completion: 'retired', score: [[6, 4], [2, 1]]}), []);
  assert.ok(matchProblems({...m, completion: 'retired', score: [[6, 4], [6, 1]]}).length, 'a retired match has no winner on sets');
  assert.deepEqual(matchProblems({...m, completion: 'walkover', score: []}), []); assert.ok(matchProblems({...m, completion: 'walkover', score: [[6, 0]]}).length);
  assert.deepEqual(matchProblems({...m, bestOf: 5, finalSetTieBreak: 10, score: [[6, 4], [4, 6], [6, 7, [5, 7]], [6, 3], [7, 6, [10, 7]]]}), []);
  assert.ok(matchProblems({...m, surface: 'sand', round: 'R3', score: [[6, 4], [6, 4]]}).length >= 2);
});

test('identities: stable id from the tour id, never from a name; age in completed years', () => {
  assert.equal(playerId('ATP', 'GJ37'), 'tn-atp-gj37');
  const ds = clone(FX); ds.players[0].id = 'tn-atp-aurel-fixture'; assert.ok(validateDataset(ds, FREG, {structureOnly: true}).some(x => /stable, from the tour id/.test(x)));
  const d2 = clone(FX); d2.players[1].tourId = d2.players[0].tourId; d2.players[1].id = d2.players[0].id; assert.ok(validateDataset(d2, FREG, {structureOnly: true}).some(x => /duplicate id|used twice/.test(x)));
  assert.equal(ageOn('1996-07-02', '2026-07-01'), 29); assert.equal(ageOn('1996-07-02', '2026-07-02'), 30); assert.equal(ageOn(null, '2026-07-02'), null);
});

test('fixtures: fictional, valid in structure; strict validation refuses values from a source without verified rights', () => {
  assert.equal(FX.fixture, true); assert.match(FX.notice, /FICTIONAL/);
  assert.deepEqual(validateDataset(FX, FREG, {structureOnly: true}), []);
  const strict = validateDataset(FX, FREG); assert.ok(strict.length && strict.every(x => /fixture-restricted-source/.test(x)));
  const d = clone(FX); d.rankings[0].entries[3].points = d.rankings[0].entries[0].points + 1; assert.ok(validateDataset(d, FREG, {structureOnly: true}).some(x => /more points than rank/.test(x)));
  const m = clone(FX); m.matches[0].surface = m.matches[0].surface === 'hard' ? 'clay' : 'hard'; assert.ok(validateDataset(m, FREG, {structureOnly: true}).some(x => /surface differs from its edition/.test(x)));
});

test('rights gate: restricted identities hide the player, restricted values are withheld, nothing restricted reaches the view', () => {
  const {view, withheld} = publicView(FX, FREG);
  assert.equal(withheld.players, 1); assert.equal(view.players.length, FX.players.length - 1);
  const s = JSON.stringify(view); assert.ok(!/"source":\{"id":"fixture-restricted-source"/.test(s), 'no restricted value left');
  const hidden = FX.players.find(p => p.identity.source.id === 'fixture-restricted-source'); assert.ok(!s.includes(hidden.name));
  assert.ok(view.matches.every(m => m.winner !== hidden.id && m.loser !== hidden.id));
  const nat = view.players.find(p => p.nationality.availability === 'restricted'); assert.equal(nat.nationality.value, null); assert.match(nat.nationality.reason, /withheld/);
  const a = availability(view); assert.deepEqual([a.nationalities.restricted, a.birthDates.unavailable], [1, 1]);
  assert.equal(gate(null, FREG), null);
  // matches with restricted provenance are removed as a whole
  const d = clone(FX); d.matchesProvenance.source.id = 'fixture-restricted-source'; const v2 = publicView(d, FREG).view; assert.equal(v2.matches.length, 0); assert.equal(v2.withheld.matches, FX.matches.length);
});

test('descriptive views: ranking history, record by surface, participation and draws come straight from the data', () => {
  const {view} = publicView(FX, FREG), id = view.players[0].id;
  const h = rankingHistory(view, id); assert.equal(h.length, FX.rankings.length); assert.deepEqual(h.map(x => x.date), FX.rankings.map(r => r.date));
  const rec = recordBySurface(view, id), mine = view.matches.filter(m => m.completion !== 'walkover' && (m.winner === id || m.loser === id));
  assert.equal(Object.values(rec).reduce((s, r) => s + r.won + r.lost, 0), mine.length);
  const part = participation(view, id); assert.ok(part.every(p => p.result));
  const ed = FX.tournaments[0].editions[0].id, rounds = editionResults(view, ed).map(r => r.round); assert.deepEqual(rounds, rounds.slice().sort((a, b) => ['QF', 'SF', 'F'].indexOf(a) - ['QF', 'SF', 'F'].indexOf(b)));
  assert.equal(scoreText({completion: 'completed', score: [[7, 6, [7, 5]], [3, 6], [6, 2]]}), '7–6(5) 3–6 6–2'); assert.equal(scoreText({completion: 'walkover', score: []}), 'w/o');
});

test('publication: fixtures and restricted sources can never be published; an approved verified source is required', () => {
  assert.ok(publicationProblems(FX, FREG, ['lanova-tennis-fixtures']).some(x => /fixture/.test(x)));
  const d = clone(FX); delete d.fixture; d.players = d.players.filter(p => p.identity.source.id !== 'fixture-restricted-source');
  assert.ok(publicationProblems(d, FREG, ['lanova-tennis-fixtures']).some(x => /no verified publication rights/.test(x)), 'restricted values remain refused');
  assert.ok(publicationProblems(publicView(d, FREG).view, FREG, []).some(x => /not approved by the tennis publication manifest/.test(x)));
  const pub = clone(publicView(d, FREG).view); assert.deepEqual(publicationProblems(pub, FREG, ['lanova-tennis-fixtures']), []);
});

test('ingestion: CSV with a column mapping, identity never guessed, values with row-level evidence, missing points refused', () => {
  const csv = 'atp_id,player,birth_date,nat,rank,points,ytd,career\r\nZQ01,"Doe, Fictional",1999-02-03,aaa,1,"9,000","$1,250,000",5000000\nZQ02,Other Fictional,,BBB,2,8000,,\n,No Id Fictional,2000-01-01,CCC,3,7000,1,2\n';
  const rows = parseCsv(csv); assert.equal(rows.length, 3); assert.equal(rows[0].player, 'Doe, Fictional');
  const mapping = {tour: 'ATP', columns: {tourId: 'atp_id', name: 'player', birthDate: 'birth_date', nationality: 'nat', rank: 'rank', points: 'points', prizeYtd: 'ytd', prizeCareer: 'career'}, prizeCurrency: 'USD', prizeYear: 2026};
  const {dataset, report} = ingest({rows, inputBytes: Buffer.from(csv), inputName: 'fictional.csv', mapping, source: 'gpt-work-atp-top300-research-2026', sources: TREG, asOf: '2026-11-16'});
  assert.equal(report.players, 2); assert.ok(report.problems.some(x => /row 4: no ATP id/.test(x))); assert.equal(report.problems.length, 1, report.problems.join('; '));
  const p = dataset.players[0]; assert.equal(p.id, 'tn-atp-zq01'); assert.equal(p.nationality.value, 'AAA'); assert.equal(p.prizeMoney.ytd.value, 1250000); assert.equal(p.prizeMoney.ytd.nature, 'REPORTED');
  assert.deepEqual(p.prizeMoney.ytd.evidence.locator, {row: 2, column: 'ytd'}); assert.equal(p.ageAsOf.value, 27);
  assert.equal(dataset.players[1].birthDate.nature, 'UNAVAILABLE'); assert.equal(dataset.players[1].prizeMoney.career.value, null);
  assert.equal(report.sourceRights, 'pending-review'); assert.deepEqual([report.publicView.players.shown, report.publicView.players.withheld], [0, 2], 'restricted source: nothing in the public view');
  const r2 = ingest({rows: parseCsv('atp_id,player,rank,points\nZQ01,A,1,\n'), inputBytes: Buffer.from('x'), inputName: 'f.csv', mapping, source: 'gpt-work-atp-top300-research-2026', sources: TREG, asOf: '2026-11-16'});
  assert.equal(r2.dataset.rankings.length, 0); assert.ok(r2.report.problems.some(x => /never set to 0/.test(x)));
});

test('ingestion guard: restricted data cannot be written inside the repository (only outside it or under the git-ignored .private/)', () => {
  assert.throws(() => assertOutputAllowed('lanova/markets/tennis/data/x', 'pending-review', '.'), /refusing to write restricted data inside the repository/);
  assert.throws(() => assertOutputAllowed('tests/fixtures/tennis/../../../lanova', 'pending-review', '.'), /inside the repository/);
  assert.doesNotThrow(() => assertOutputAllowed('.private/atp', 'pending-review', '.'));
  assert.doesNotThrow(() => assertOutputAllowed(join(mkdtempSync(join(tmpdir(), 'tn-')), 'out'), 'pending-review', '.'));
  assert.doesNotThrow(() => assertOutputAllowed('lanova/markets/tennis/data/inputs', 'verified', '.'));
});

test('public tennis file: reproduces from approved inputs; today it publishes no player and names the pending sources', () => {
  const b = build(); assert.deepEqual(b.problems, []); assert.equal(b.text, readFileSync(OUT, 'utf8'));
  assert.equal(b.out.players.length, 0); assert.ok(b.out.pendingSources.includes('gpt-work-atp-top300-research-2026'));
});

test('publication gate: passes as committed; refuses restricted values in any tracked file, fixtures in public data, a manifest approving an unverified source', () => {
  assert.deepEqual(checkTennis().problems, []);
  const files = ['lanova/markets/tennis/data/tennis.json', 'docs/leak.json'];
  const leak = JSON.stringify({rows: [{metric: 'rank', value: 12, source: {id: 'gpt-work-atp-top300-research-2026'}}]});
  const run = (mods, extra = []) => checkTennis({read: p => (p in mods ? Buffer.from(mods[p]) : readFileSync(p)), tracked: () => [...files.filter(f => !f.startsWith('docs/') || f in mods), ...extra]}).problems;
  assert.ok(run({'docs/leak.json': leak}).some(x => /docs\/leak\.json: carries values attributed to restricted source/.test(x)));
  const fx = readFileSync('tests/fixtures/tennis/dataset.json', 'utf8');
  assert.ok(run({'docs/other.json': fx}, ['docs/other.json']).some(x => /tennis dataset outside the public file/.test(x)));
  const pub = JSON.parse(readFileSync(OUT, 'utf8')); pub.fixture = true;
  assert.ok(run({[OUT]: JSON.stringify(pub, null, 1) + '\n'}).some(x => /does not reproduce|SHA-256 differs|fixture data/.test(x)));
  const man = JSON.parse(readFileSync('lanova/markets/tennis/publication-manifest.json', 'utf8')); man.approvedSources = ['gpt-work-atp-top300-research-2026'];
  assert.ok(run({'lanova/markets/tennis/publication-manifest.json': JSON.stringify(man)}).some(x => /not verified for public display/.test(x)));
});
