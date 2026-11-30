// Adversarial tests of the Markets publication trust boundary (PR #32 P1 remediation). Every bypass reported by the audit
// is attempted here against the real committed data, in memory (nothing on disk is changed):
//   coordinated data + manifest (+ policy) tampering · registry rights-status manipulation · synthetic values relabelled
//   REPORTED / OBSERVED / DERIVED · unlisted files · modified generator/checker · weakened policy · Wikipedia results
//   without confirmed revision · financial-schema negatives · approval forgery (author, stale commit, wrong approver).
// Fictional financial values appear ONLY in this test file, never in data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkMarkets, POLICY} from '../scripts/markets/check_markets.mjs';
import {analyseChange, decide, baseApprovers, APPROVAL_WORKFLOW, CONTROL_FILES} from '../scripts/markets/publication_approval.mjs';
import {verifySources, readMatrix, RECORD as WP_RECORD} from '../scripts/markets/verify_wikipedia_sources.mjs';
import {validateFinancial, loadDictionary} from '../lanova/markets/financial-schema.js';
import {validateDatapoint, checkRegistry} from '../lanova/markets/schema.js';

const D = 'lanova/markets/data', ST = `${D}/standings.cc-by-sa.json`, CL = `${D}/clubs.cc-by-sa.json`, FI = `${D}/financials.json`, REG = `${D}/source-registry.json`, MAN = `${D}/manifest.json`, WP = `${D}/inputs/wikipedia-results-evidence.json`, IN = `${D}/inputs/ofb-results-2012-2027.cc-by-sa.json`;
const sha = b => createHash('sha256').update(b).digest('hex');
const J = p => JSON.parse(readFileSync(p, 'utf8'));
const S = o => JSON.stringify(o, null, 1) + '\n';
const reader = mods => p => (p in mods ? Buffer.from(mods[p]) : readFileSync(p));
const run = (mods, opt = {}) => checkMarkets({read: reader(mods), ...opt}).problems;
// The attacker's best effort: edit data, then rewrite the manifest AND the policy hashes so every hash matches.
function coordinated(mods, policyEdit = p => p) {
  const man = J(MAN);
  for (const [p, t] of Object.entries(mods)) if (p in man.outputs) man.outputs[p] = sha(t); else if (p in man.inputs) man.inputs[p] = sha(t);
  const all = {...mods, [MAN]: S(man)}, pol = J(POLICY);
  for (const [p, t] of Object.entries(all)) pol.artifacts[p] = sha(t);
  return {...all, [POLICY]: S(policyEdit(pol))};
}
const has = (problems, re) => problems.some(p => re.test(p));
const changedOf = mods => Object.keys(mods);
const basePolicy = J(POLICY);

test('baseline: the committed Markets data pass the independent check', () => assert.deepEqual(run({}), []));

test('data tampered alone, or with the manifest rewritten: refused by the policy hashes', () => {
  const st = J(ST); st.tables.find(t => t.status === 'complete').rows[0].points += 3;
  assert.ok(has(run({[ST]: S(st)}), /standings.*SHA-256 differs from the policy/));
  const man = J(MAN); man.outputs[ST] = sha(S(st));
  const p = run({[ST]: S(st), [MAN]: S(man)});
  assert.ok(has(p, /standings.*differs from the policy/) && has(p, /manifest.*differs from the policy/));
});

test('data + manifest + policy hashes all rewritten: the table is recomputed from its evidence and refused; the PR needs independent approval', () => {
  const st = J(ST), t = st.tables.find(x => x.competition === 'en-premier-league' && x.status === 'complete'); t.rows[0].points += 3;
  const mods = coordinated({[ST]: S(st)});
  assert.ok(has(run(mods), /en-premier-league.*does not match a recomputation/));
  const a = analyseChange({basePolicy, headPolicy: JSON.parse(mods[POLICY]), changed: changedOf(mods)});
  assert.equal(a.authorisationChange, true);
  assert.equal(decide({analysis: a, reviews: [], headSha: 'h', approvers: ['KevinKo77'], author: 'someone'}).authorised, false);
});

test('a table with fabricated match ids, foreign match ids or an inflated played count is refused', () => {
  const st = J(ST), t = st.tables.find(x => x.competition === 'en-premier-league' && x.status === 'complete');
  t.provenance.evidence.locator.matchIds = [...t.provenance.evidence.locator.matchIds.slice(1), 999999999];
  assert.ok(has(run(coordinated({[ST]: S(st)})), /not results of this table/));
  const st2 = J(ST), t2 = st2.tables.find(x => x.competition === 'es-laliga' && x.status === 'complete');
  t2.matchesPlayed += 1; t2.provenance.value = `${t2.matchesPlayed} results`;
  assert.ok(has(run(coordinated({[ST]: S(st2)})), /matchesPlayed differs/));
  const st3 = J(ST), t3 = st3.tables.find(x => x.competition === 'es-laliga' && x.season === '2026/27');
  t3.provenance.evidence.locator.ids = t3.provenance.evidence.locator.ids.slice(5);   // drop results, keep the table
  assert.ok(has(run(coordinated({[ST]: S(st3)})), /es-laliga 2026\/27.*(recomputation|matchesPlayed)/));
});

test('registry rights-status manipulation: flipping a pending source to "verified" authorises nothing', () => {
  const reg = J(REG), ch = reg.sources.find(s => s.id === 'companies-house-uk');
  Object.assign(ch.rights, {status: 'verified', evidence: 'forged', reviewedOn: '2026-11-30', permittedUses: ['public-display']}); ch.licence ??= 'forged';
  assert.ok(has(run({[REG]: S(reg)}), /source-registry.*differs from the policy/));
  // with a financial value from it, and every hash rewritten
  const fi = J(FI), m = fi.clubs.find(c => c.club.startsWith('en-')).metrics.revenue;
  Object.assign(m, {value: 500000000, nature: 'REPORTED', quality: 'VERIFIED', source: {id: 'companies-house-uk', ref: 'forged'}, reason: undefined});
  const p = run(coordinated({[REG]: S(reg), [FI]: S(fi)}));
  assert.ok(has(p, /companies-house-uk is not approved by the publication policy/));
  // even if the attacker also approves the source in the policy: no verifier for financial values; and the PR widens authority
  const mods = coordinated({[REG]: S(reg), [FI]: S(fi)}, pol => ({...pol, approvedSources: [...pol.approvedSources, 'companies-house-uk'], registryEntries: {...pol.registryEntries, 'companies-house-uk': sha(JSON.stringify(ch))}}));
  assert.ok(has(run(mods), /no reviewed verifier exists yet for financial values/));
  const a = analyseChange({basePolicy, headPolicy: JSON.parse(mods[POLICY]), changed: changedOf(mods)});
  assert.ok(a.widened.some(w => /companies-house-uk/.test(w)));
});

test('registry entry of an approved source changed (e.g. permitted uses widened) is refused', () => {
  const reg = J(REG); reg.sources.find(s => s.id === 'ofb-data-1.24.6').rights.permittedUses.push('resale');
  assert.ok(has(run(coordinated({[REG]: S(reg)})), /registry entry ofb-data-1.24.6 differs from the reviewed entry/));
});

test('synthetic values relabelled REPORTED / OBSERVED / DERIVED are refused', () => {
  const cl = J(CL), en = cl.clubs.find(c => c.country === 'GB-ENG' && c.facts.stadiumCapacity.value !== null);
  en.facts.stadiumCapacity.value = 123456;   // REPORTED, evidence kept: read back from the source record
  assert.ok(has(run(coordinated({[CL]: S(cl)})), /value differs from the source record/));
  const cl2 = J(CL), es = cl2.clubs.find(c => c.country === 'ES');
  es.identity.value = 'Q999999999';   // OBSERVED identity
  assert.ok(has(run(coordinated({[CL]: S(cl2)})), /value not found at lanova\/cases\/spain-data/));
  const cl3 = J(CL), c3 = cl3.clubs.find(c => c.country === 'GB-ENG' && c.facts.city.value === null) ?? cl3.clubs.find(c => c.country === 'GB-ENG');
  c3.facts.founded = {...c3.facts.city, metric: 'founded', value: '1066', nature: 'REPORTED', quality: 'VERIFIED', reason: undefined};   // synthetic with no or copied evidence
  delete c3.facts.founded.evidence;
  assert.ok(has(run(coordinated({[CL]: S(cl3)})), /evidence\.document/));
  const st = J(ST), t = st.tables.find(x => x.status === 'unavailable');   // fabricate a DERIVED table where none exists
  const donor = st.tables.find(x => x.competition === t.competition && x.status === 'complete');
  Object.assign(t, {status: 'complete', rows: donor.rows, provenance: {...donor.provenance, period: {label: t.season}}});
  assert.ok(has(run(coordinated({[ST]: S(st)})), /not results of this table|recomputation/));
});

test('a value whose evidence points to a document the checker cannot re-verify is refused (fail closed)', () => {
  const cl = J(CL), en = cl.clubs.find(c => c.country === 'GB-ENG');
  const fake = S({capacity: 70000});
  en.facts.stadiumCapacity = {...en.facts.stadiumCapacity, value: 70000, nature: 'REPORTED', quality: 'VERIFIED', source: {id: 'ofb-data-1.24.6', ref: 'x'},
    evidence: {document: {id: 'attacker:doc', path: `${D}/inputs/forged.json`, sha256: sha(fake)}, locator: {capacity: true}, transformation: 'copied'}};
  delete en.facts.stadiumCapacity.reason;
  assert.ok(has(run(coordinated({[CL]: S(cl), [`${D}/inputs/forged.json`]: fake}), {list: [...Object.keys(basePolicy.artifacts).filter(p => p.startsWith(D)), `${D}/inputs/forged.json`]}), /cannot re-verify/));
});

test('unavailable values stay null; SIMULATED nature is refused', () => {
  const cl = J(CL), f = cl.clubs.flatMap(c => Object.values(c.facts ?? {})).find(x => x.nature === 'UNAVAILABLE');
  f.value = 0; assert.ok(has(run(coordinated({[CL]: S(cl)})), /value null/));
  const fi = J(FI); fi.clubs[0].metrics.revenue.nature = 'SIMULATED';
  assert.ok(has(run(coordinated({[FI]: S(fi)})), /SIMULATED|not allowed/));
});

test('a file not listed by the policy is refused', () => {
  const list = [...Object.keys(basePolicy.artifacts).filter(p => p.startsWith(D)), `${D}/unreviewed-dataset.json`];
  assert.ok(has(run({[`${D}/unreviewed-dataset.json`]: '{}'}, {list}), /unreviewed-dataset.json: not approved/));
});

test('a modified generator, checker or validation module is refused until a reviewed policy pins it', () => {
  for (const f of ['scripts/markets/build_markets.mjs', 'scripts/markets/check_markets.mjs', 'lanova/markets/schema.js', 'lanova/markets/standings.js', 'lanova/cases/ranking.js', 'scripts/markets/verify_wikipedia_results.py'])
    assert.ok(has(run({[f]: readFileSync(f, 'utf8') + '\n// changed'}), new RegExp(`${f.replace(/[.]/g, '\\.')}: SHA-256 differs`)), f);
});

test('a weakened policy is refused or reported as widening publication authority', () => {
  const pol = J(POLICY);
  assert.ok(has(run({[POLICY]: S({...pol, defaultDecision: 'ALLOW'})}), /deny-by-default/));
  const unpinned = structuredClone(pol); delete unpinned.artifacts[ST];
  assert.ok(has(run({[POLICY]: S(unpinned)}), /standings.*not approved/));
  const code = structuredClone(pol); delete code.artifacts['lanova/markets/schema.js'];
  const a = analyseChange({basePolicy, headPolicy: code, changed: [POLICY]});
  assert.ok(a.authorisationChange && a.widened.some(w => /schema\.js/.test(w)));
  const ap = analyseChange({basePolicy, headPolicy: {...pol, approvers: ['attacker']}, changed: [POLICY]});
  assert.ok(ap.widened.some(w => /approvers/.test(w)));
  assert.ok(analyseChange({basePolicy, headPolicy: null, changed: [POLICY]}).widened.some(w => /deleted/.test(w)));
  assert.ok(has(checkMarkets({read: p => { if (p === POLICY) throw new Error('gone'); return readFileSync(p); }}).problems, /policy unreadable/));
});

test('Wikipedia-sourced results: used only with a confirmed revision cell', () => {
  const wp = J(WP), row = wp.rows.find(r => r.agrees);
  assert.ok(row, 'at least one confirmed row');
  row.agrees = false;
  assert.ok(has(run(coordinated({[WP]: S(wp)})), new RegExp(`match ${row.matchId} used although its Wikipedia provenance is not confirmed`)));
  const wp2 = J(WP); wp2.rows = wp2.rows.filter(r => r.matchId !== row.matchId);
  assert.ok(has(run(coordinated({[WP]: S(wp2)})), new RegExp(`match ${row.matchId}: Wikipedia-sourced result without revision evidence`)));
  const wp3 = J(WP), r3 = wp3.rows.find(r => r.agrees); r3.scoreInRevision = [9, 9]; r3.scoreInRecord = [9, 9];   // evidence edited to "agree" with nothing
  assert.ok(has(run(coordinated({[WP]: S(wp3)})), new RegExp(`Wikipedia evidence for match ${r3.matchId} is inconsistent`)));
  const wp4 = J(WP); wp4.documents.find(d => wp4.rows.some(r => r.agrees && r.document === d.id)).url = 'https://example.invalid/'; assert.ok(has(run(coordinated({[WP]: S(wp4)})), /inconsistent/));
  // every Wikipedia-sourced row of the input has an evidence row naming its revision and cell, or is unconfirmed and unused
  const inp = J(IN), ix = Object.fromEntries(inp.columns.map((c, i) => [c, i])), ev = new Map(J(WP).rows.map(r => [r.matchId, r]));
  const wrows = inp.matches.filter(m => m[ix.resultOrigin] === 'wikipedia');
  assert.ok(wrows.length > 0 && wrows.every(m => ev.has(m[ix.matchId])));
  for (const r of J(WP).rows.filter(r => r.agrees)) assert.ok(r.document && /^match_[A-Z0-9]+_[A-Z0-9]+$/.test(r.locator) && JSON.stringify(r.scoreInRevision) === JSON.stringify(r.scoreInRecord));
  for (const d of J(WP).documents) assert.ok(d.revid && /^[0-9a-f]{64}$/.test(d.wikitextSha256) && /oldid=\d+$/.test(d.url) && /CC BY-SA/.test(d.licence) && d.attribution);
});

test('approval: only an independent GitHub review on the exact head commit authorises a change', () => {
  const a = {authorisationChange: true, widened: [], reasons: ['x']}, H = 'abc123';
  const R = (login, state, commit_id = H, t = '2026-11-30T10:00:00Z') => ({user: {login}, state, commit_id, submitted_at: t});
  assert.equal(decide({analysis: a, reviews: [R('rev', 'APPROVED')], headSha: H, approvers: ['rev'], author: 'dev'}).authorised, true);
  assert.equal(decide({analysis: a, reviews: [R('dev', 'APPROVED')], headSha: H, approvers: ['dev'], author: 'dev'}).authorised, false, 'author approving own PR');
  assert.equal(decide({analysis: a, reviews: [R('rev', 'APPROVED', 'old')], headSha: H, approvers: ['rev'], author: 'dev'}).authorised, false, 'stale commit');
  assert.equal(decide({analysis: a, reviews: [R('other', 'APPROVED')], headSha: H, approvers: ['rev'], author: 'dev'}).authorised, false, 'not an approver of the base');
  assert.equal(decide({analysis: a, reviews: [R('rev', 'APPROVED'), R('rev', 'CHANGES_REQUESTED', H, '2026-11-30T11:00:00Z')], headSha: H, approvers: ['rev'], author: 'dev'}).authorised, false, 'superseded');
  assert.equal(decide({analysis: a, reviews: [R('rev', 'APPROVED'), R('rev', 'DISMISSED', H, '2026-11-30T11:00:00Z')], headSha: H, approvers: ['rev'], author: 'dev'}).authorised, false, 'dismissed');
  assert.equal(decide({analysis: a, reviews: [R('rev', 'COMMENTED')], headSha: H, approvers: ['rev'], author: 'dev'}).authorised, false);
  assert.equal(decide({analysis: a, reviews: [], reviewsError: 'HTTP 403', headSha: H, approvers: ['rev'], author: 'dev'}).authorised, false, 'fail closed');
  assert.equal(decide({analysis: a, reviews: [R('rev', 'APPROVED')], headSha: H, approvers: [], author: 'dev'}).authorised, false, 'no approver');
  assert.equal(decide({analysis: {authorisationChange: false}, reviews: [], headSha: H, approvers: [], author: 'dev'}).authorised, true);
  // approvers come from the base: its policy, or (bootstrap) the code owners of .github/ on the base
  assert.deepEqual(baseApprovers(null, '/lanova/x/ @a\n/.github/   @KevinKo77\n'), ['KevinKo77']);
  assert.deepEqual(baseApprovers({approvers: ['rev']}, '/.github/ @x'), ['rev']);
  assert.equal(analyseChange({basePolicy: null, headPolicy: basePolicy, changed: [POLICY]}).bootstrap, true);
  assert.equal(analyseChange({basePolicy: null, headPolicy: null, changed: ['index.html']}).authorisationChange, false);
  assert.equal(analyseChange({basePolicy, headPolicy: basePolicy, changed: ['index.html', 'lanova/markets/app.js']}).authorisationChange, false);
  assert.equal(analyseChange({basePolicy, headPolicy: basePolicy, changed: [`${D}/new.json`]}).authorisationChange, true);
});

// ------------------------------------------------------------------------------------------ approval workflow (final re-audit)
const WF = APPROVAL_WORKFLOW, wfText = readFileSync(WF, 'utf8');
const noReview = a => decide({analysis: a, reviews: [], headSha: 'h1', approvers: basePolicy.approvers, author: 'author'});
const selfReview = a => decide({analysis: a, reviews: [{user: {login: 'KevinKo77'}, state: 'APPROVED', commit_id: 'h1', submitted_at: 't'}], headSha: 'h1', approvers: basePolicy.approvers, author: 'KevinKo77'});

test('the approval workflow is pinned by the policy and is a publication-control file', () => {
  assert.equal(basePolicy.artifacts[WF], sha(readFileSync(WF)));
  assert.ok(CONTROL_FILES.includes(WF) && CONTROL_FILES.includes('.github/CODEOWNERS') && CONTROL_FILES.includes('.github/workflows/lanova-v3-validation.yml'));
});

test('workflow-only modification: refused by the pinned hash and classified as an authorisation change needing independent review', () => {
  const weakened = wfText.replace('pull_request_target:', 'workflow_dispatch:').replace(/node scripts\/markets\/publication_approval\.mjs[^\n]*/, 'echo PASS');
  assert.ok(has(run({[WF]: weakened}), /markets-publication-approval\.yml: SHA-256 differs from the policy/));
  const a = analyseChange({basePolicy, headPolicy: basePolicy, changed: [WF]});
  assert.equal(a.authorisationChange, true); assert.ok(a.reasons.some(r => /publication-control files changed: .*markets-publication-approval\.yml/.test(r)));
  assert.equal(noReview(a).authorised, false); assert.equal(selfReview(a).authorised, false);
  // deleting the workflow is the same change
  assert.ok(has(checkMarkets({read: p => { if (p === WF) throw new Error('deleted'); return readFileSync(p); }}).problems, /markets-publication-approval\.yml: pinned by the policy but missing/));
  // other control files too, even when no policy exists on either side (e.g. a pull request to main before Markets)
  for (const f of ['.github/CODEOWNERS', '.github/workflows/lanova-v3-validation.yml', 'scripts/markets/publication_approval.mjs'])
    assert.equal(analyseChange({basePolicy: null, headPolicy: null, changed: [f]}).authorisationChange, true, f);
});

test('coordinated workflow + policy modification (hash re-pinned, or workflow unpinned): the gate passes the hashes but approval is still required', () => {
  const weakened = wfText.replace(/node scripts\/markets\/publication_approval\.mjs[^\n]*/, 'echo PASS');
  const mods = coordinated({[WF]: weakened});
  assert.ok(!has(run(mods), /markets-publication-approval\.yml/), 'hash now matches the rewritten policy');
  const head = JSON.parse(mods[POLICY]), a = analyseChange({basePolicy, headPolicy: head, changed: [WF, POLICY]});
  assert.ok(a.authorisationChange && a.reasons.some(r => /policy is changed/.test(r)) && a.reasons.some(r => /control files/.test(r)));
  assert.equal(noReview(a).authorised, false); assert.equal(selfReview(a).authorised, false);
  // approval by an approver the PR itself adds is ignored: approvers come from the BASE policy
  const add = {...head, approvers: [...head.approvers, 'accomplice']}, a2 = analyseChange({basePolicy, headPolicy: add, changed: [WF, POLICY]});
  assert.ok(a2.widened.some(w => /approvers/.test(w)));
  assert.equal(decide({analysis: a2, reviews: [{user: {login: 'accomplice'}, state: 'APPROVED', commit_id: 'h1', submitted_at: 't'}], headSha: 'h1', approvers: baseApprovers(basePolicy, null), author: 'author'}).authorised, false);
  // unpinning the workflow from the policy
  const un = structuredClone(basePolicy); delete un.artifacts[WF];
  const a3 = analyseChange({basePolicy, headPolicy: un, changed: [WF, POLICY]});
  assert.ok(a3.widened.some(w => /approval workflow is no longer pinned/.test(w))); assert.equal(noReview(a3).authorised, false);
});

test('the authoritative approval job runs from the base branch and never executes pull-request code', () => {
  const job = wfText.slice(wfText.indexOf('\n  approval:'));
  assert.match(wfText, /\non:\n  pull_request_target:\n    types: \[[^\]]*\]\n\npermissions:/, 'pull_request_target is the ONLY trigger');
  assert.match(job, /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/); assert.doesNotMatch(job, /pull_request\.head\.sha \}\}\n\s*persist/);
  assert.doesNotMatch(job, /npm |npx |pip |make |\.\/|RUNNER_TEMP|git (checkout|switch|merge|reset)/, 'nothing from the pull request is installed or executed');
  assert.match(job, /persist-credentials: false/); assert.match(job, /node scripts\/markets\/publication_approval\.mjs --base "\$BASE" --head "\$HEAD_SHA"/);
  assert.doesNotMatch(job, /--report-only|\bif:/);
  for (const t of [wfText, readFileSync('.github/workflows/markets-publication-approval-report.yml', 'utf8')]) {
    assert.match(t, /permissions:\n  contents: read\n  pull-requests: read\n/); assert.doesNotMatch(t, /:\s*write\b|write-all|secrets\./);
  }
});

test('no other workflow can report the required check name (a skipped job with that name would count as passed)', () => {
  const NAME = 'Markets publication approval (independent review)';
  const files = readdirSync('.github/workflows').map(f => `.github/workflows/${f}`);
  const withName = files.filter(f => readFileSync(f, 'utf8').includes(`name: ${NAME}`));
  assert.deepEqual(withName, [WF]);
  const rep = readFileSync('.github/workflows/markets-publication-approval-report.yml', 'utf8');
  assert.match(rep, /name: Markets publication approval \(report — not authoritative\)/); assert.match(rep, /--report-only/); assert.doesNotMatch(rep, /^\s*pull_request_target:/m);
  // a new or edited workflow file anywhere is a publication-control change
  for (const f of ['.github/workflows/new-spoof.yml', '.github/workflows/markets-publication-approval-report.yml', 'docs/CODEOWNERS'])
    assert.ok(analyseChange({basePolicy, headPolicy: basePolicy, changed: [f]}).authorisationChange, f);
});

// ------------------------------------------------------------------------------------------ Wikipedia sources (final re-audit)
test('Wikipedia sources: committed revision bytes reproduce the recorded hashes; every confirmed record agrees with the evidence', () => {
  const v = verifySources();
  assert.deepEqual(v.problems, []); assert.equal(v.text, readFileSync(WP_RECORD, 'utf8'));
  const s = v.record.summary; assert.equal(s.evidenceAgrees, s.records, 'the two implementations agree on every record');
  // the 69 Premier League 2026/27 and LaLiga 2024/25 records of the previous audit stay confirmed
  const prev = v.record.rows.filter(r => [1387135459, 1378085900].includes(r.revid)); assert.equal(prev.length, 69); assert.ok(prev.every(r => r.confirmed));
  assert.deepEqual(v.record.revisions.slice(0, 2).map(r => [r.revid, r.sha1]), [[1387135459, '189360730c9c5c8cdbb6c994b367e5add14cf636'], [1378085900, 'd23d93f335c03038d3866b44800f01d795464698']]);
  assert.equal(s.confirmed, 571, 'every Wikipedia-sourced record confirmed, Bundesliga 2026/27 included'); assert.ok(v.record.rows.every(r => r.confirmed || r.evidenceAgrees));
  for (const r of v.record.revisions) assert.ok(Object.values(r.checks).every(Boolean) && r.retrievals >= 2, r.revid);
});

test('Wikipedia sources: altered revision bytes, a forged retrieval or a changed cell are caught', () => {
  const W = 'lanova/markets/data/sources/wikipedia', LL = `${W}/en-2024-25-la-liga-1378085900.wikitext`, LOG = `${W}/retrievals.json`;
  const ll = readFileSync(LL, 'utf8'), cell = ll.match(/\| match_RMA_RSO = [^\n]*/)[0];
  const swapped = ll.replace(cell, '| match_RMA_RSO = 0–2');   // a different score in the "revision"
  const p = verifySources(reader({[LL]: swapped})).problems;
  assert.ok(p.some(x => /1378085900: sha1EqualsMediaWiki failed/.test(x)) && p.some(x => /the evidence file differs from the independent reconciliation/.test(x)));
  assert.ok(has(run(coordinated({[LL]: swapped})), /Wikipedia source verification/));   // even with every hash re-pinned
  const log = J(LOG); log.revisions[1].retrievals[1].sha256 = '0'.repeat(64);
  assert.ok(verifySources(reader({[LOG]: S(log)})).problems.some(x => /1378085900: retrievalsIdentical failed/.test(x)));
  const log2 = J(LOG); log2.revisions[0].mediawikiSha1 = 'f'.repeat(40);   // claimed MediaWiki SHA-1 changed
  assert.ok(verifySources(reader({[LOG]: S(log2)})).problems.some(x => /1387135459: sha1EqualsMediaWiki failed/.test(x)));
  const rec = J(WP_RECORD); rec.summary.confirmed = 70;
  assert.ok(has(run(coordinated({[WP_RECORD]: S(rec)})), /does not reproduce from the committed revisions/));
  // the independent parser reads both layouts ("|match_X_Y=[[…|2–1]]" and "| match_X_Y = 1–1")
  const m = readMatrix('|name_AAA=[[A F.C.|A]]\n| name_BBB = {{nobr|[[B]]}}\n|match_AAA_BBB=[[A–B rivalry|2–1]]\n| match_BBB_AAA = 1–1<ref>x</ref>\n|match_AAA_CCC=\n');
  assert.deepEqual([m.names.AAA, m.names.BBB, m.cells.AAA_BBB, m.cells.BBB_AAA, m.cells.AAA_CCC], ['A F.C.', 'B', [2, 1], [1, 1], null]);
});

// ------------------------------------------------------------------------------------------ financial schema (fictional values, tests only)
const DICT = loadDictionary(J(`${D}/financial-metrics.json`));
const doc = (id, version = 1, publishedOn = '2026-03-01') => ({id, type: 'annual-accounts', version, publishedOn, url: 'https://example.invalid/accounts.pdf', sha256: 'a'.repeat(64)});
const base = (o = {}) => ({domain: 'financial', metric: 'revenue', value: 100, unit: 'money', currency: 'GBP', nature: 'REPORTED',
  entity: {legalName: 'Fictional Football Club Limited', registrationId: '00000000', jurisdiction: 'GB-EAW', relationToClub: 'operating company'}, scope: 'standalone',
  standard: {name: 'UK GAAP FRS 102', reportedCurrency: 'GBP'}, period: {start: '2025-07-01', end: '2026-06-30', months: 12, fiscalYear: 'FY2025/26'},
  lineItem: {caption: 'Turnover', page: 12}, document: doc('d1'), restatement: null, ...o});
const FIN = (extra = {}) => ({dictionary: DICT, documents: new Map([['d0', doc('d0', 1, '2025-03-01')], ['d1', doc('d1')], ['d2', doc('d2', 1, '2027-03-01')]]), ...extra});

test('financial schema: a complete reported figure passes; each missing element is refused', () => {
  assert.deepEqual(validateFinancial(base(), FIN()), []);
  const neg = [[{entity: {legalName: 'X'}}, /entity\.registrationId/], [{scope: 'group'}, /scope/], [{standard: {name: 'IFRS', reportedCurrency: 'EUR'}}, /currency/],
    [{period: {start: '2026-06-30', end: '2025-07-01', months: 12, fiscalYear: 'x'}}, /period/], [{period: {start: '2025-07-01', end: '2026-06-30', months: 0, fiscalYear: 'x'}}, /months/],
    [{lineItem: {}}, /caption/], [{document: {...doc('d1'), sha256: 'nope'}}, /document/], [{document: doc('unregistered')}, /document register/],
    [{metric: 'brandValue'}, /dictionary/], [{unit: 'ratio'}, /unit/]];
  for (const [o, re] of neg) assert.ok(validateFinancial(base(o), FIN()).some(p => re.test(p)), re);
  const noRest = base(); delete noRest.restatement; assert.ok(validateFinancial(noRest, FIN()).some(p => /restatement must be stated/.test(p)));
});

test('financial schema: restatements must come from a later document or version', () => {
  assert.deepEqual(validateFinancial(base({document: doc('d2', 1, '2027-03-01'), restatement: {supersedes: 'd1', reason: 'prior-year adjustment'}}), FIN()), []);
  assert.ok(validateFinancial(base({document: doc('d0', 1, '2025-03-01'), restatement: {supersedes: 'd1', reason: 'x'}}), FIN()).some(p => /later document/.test(p)));
  assert.ok(validateFinancial(base({restatement: {supersedes: 'ghost', reason: 'x'}}), FIN()).some(p => /unknown document/.test(p)));
  assert.ok(validateFinancial(base({restatement: {supersedes: 'd0'}}), FIN()).some(p => /supersedes and reason/.test(p)));
});

test('financial schema: derived metrics are recomputed from their inputs', () => {
  const rev = base({id: 'r'}), staff = base({id: 's', metric: 'staffCosts', value: 70, lineItem: {caption: 'Staff costs'}});
  const dps = new Map([['r', rev], ['s', staff]]);
  const ratio = v => base({metric: 'staffCostRatio', unit: 'ratio', currency: null, nature: 'DERIVED', value: v, lineItem: null, calculation: {formula: 'staffCosts / revenue', inputs: ['s', 'r']}});
  assert.deepEqual(validateFinancial(ratio(0.7), FIN({datapoints: dps})), []);
  assert.ok(validateFinancial(ratio(0.5), FIN({datapoints: dps})).some(p => /does not reproduce/.test(p)));
  assert.ok(validateFinancial({...ratio(0.7), calculation: {formula: 'staffCosts / 2', inputs: ['s', 'r']}}, FIN({datapoints: dps})).some(p => /formula differs/.test(p)));
  const other = new Map([['r', {...rev, period: {...rev.period, end: '2025-06-30'}}], ['s', staff]]);
  assert.ok(validateFinancial(ratio(0.7), FIN({datapoints: other})).some(p => /share entity, period and scope/.test(p)));
  assert.ok(validateFinancial({...ratio(0.7), calculation: null}, FIN({datapoints: dps})).some(p => /calculation/.test(p)));
});

test('financial data points also need verified rights and evidence (shared contract)', () => {
  const sources = checkRegistry(J(REG));
  const dp = {...base(), quality: 'VERIFIED', period: {...base().period, label: 'FY2025/26'}, updated: {read: '2026-11-30'}, accountingBasis: 'UK GAAP FRS 102, standalone', source: {id: 'companies-house-uk', ref: 'x'}};
  const p = validateDatapoint(dp, sources, {dictionary: DICT});
  assert.ok(p.some(x => /pending-review.*refused/.test(x)) && p.some(x => /evidence\.document/.test(x)));
});
