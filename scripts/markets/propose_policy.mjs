/**
 * Prepares a Markets publication policy PROPOSAL: pins the SHA-256 of every input, configuration, generator, checker and
 * output as they are now, and lists the approved sources. It authorises nothing by itself: the proposal takes effect only
 * when a pull request containing it is approved by an independent code owner (see publication_approval.mjs and
 * lanova/markets/PUBLICATION-AND-ACCESS.md). The approval status it writes is always PENDING.
 * Usage (repo root): node scripts/markets/propose_policy.mjs --sources id1,id2 [--check]
 */
import {readFileSync, writeFileSync, readdirSync, lstatSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';

const POLICY = 'lanova/markets/publication-policy.json', DATA = 'lanova/markets/data';
// Code that decides what is built, validated or shown as verified. Presentation files (index.html, app.js, css) are not
// pinned: they cannot add data, and app.js refuses any data file whose hash differs from the policy.
export const PINNED_CODE = ['scripts/markets/extract_ofb_matches.py', 'scripts/markets/verify_wikipedia_results.py', 'scripts/markets/build_markets.mjs', 'scripts/markets/check_markets.mjs',
  'scripts/markets/publication_approval.mjs', 'scripts/markets/propose_policy.mjs', 'lanova/markets/schema.js', 'lanova/markets/financial-schema.js', 'lanova/markets/standings.js', 'lanova/markets/contract.js', 'lanova/cases/ranking.js',
  'scripts/markets/verify_wikipedia_sources.mjs', '.github/workflows/markets-publication-approval.yml', '.github/workflows/markets-publication-approval-report.yml'];
export const PINNED_INPUTS = ['lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json', 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json'];
const sha = b => createHash('sha256').update(b).digest('hex');
const walk = d => readdirSync(d).flatMap(f => { const p = `${d}/${f}`, s = lstatSync(p); if (s.isSymbolicLink()) throw new Error(`${p}: symbolic link refused`); return s.isDirectory() ? walk(p) : [p]; });

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const old = existsSync(POLICY) ? JSON.parse(readFileSync(POLICY, 'utf8')) : null;
const approvedSources = (arg('--sources') ?? old?.approvedSources?.join(',') ?? '').split(',').filter(Boolean).sort();
if (!approvedSources.length) { console.error('--sources is required (no source is approved by default)'); process.exit(1); }
const reg = JSON.parse(readFileSync(`${DATA}/source-registry.json`, 'utf8'));
const entry = id => { const s = reg.sources.find(x => x.id === id); if (!s || s.rights?.status !== 'verified') throw new Error(`${id}: not a verified source in the registry`); return sha(JSON.stringify(s)); };
const files = [...walk(DATA), ...PINNED_INPUTS, ...PINNED_CODE].sort();
const policy = {
  schema: 'lanova-markets-publication-policy-v1', defaultDecision: 'DENY',
  note: 'Reviewed list of what Markets may publish: exact SHA-256 of every input, configuration, generator, checker and output, and the sources approved for publication. Any file under lanova/markets/data/ not listed here is refused; any listed file with another hash is refused. This file authorises nothing until a pull request containing it is approved by an independent code owner (GitHub review recorded at the exact head commit) — see lanova/markets/PUBLICATION-AND-ACCESS.md.',
  approvers: old?.approvers ?? ['KevinKo77'],
  approvedSources, registryEntries: Object.fromEntries(approvedSources.map(id => [id, entry(id)])),
  artifacts: Object.fromEntries(files.map(f => [f, sha(readFileSync(f))])),
  approval: {status: 'PENDING_INDEPENDENT_REVIEW', note: 'Recorded here for information only. The authoritative approval is a GitHub review checked by scripts/markets/publication_approval.mjs; text in this file cannot approve itself.'},
};
const text = JSON.stringify(policy, null, 1) + '\n';
if (process.argv.includes('--check')) { const same = existsSync(POLICY) && readFileSync(POLICY, 'utf8') === text; console.log(same ? 'policy matches the current files' : 'policy differs from the current files'); process.exit(same ? 0 : 1); }
writeFileSync(POLICY, text); console.log(`proposal written: ${files.length} pinned files, sources ${approvedSources.join(', ')} — PENDING independent review`);
