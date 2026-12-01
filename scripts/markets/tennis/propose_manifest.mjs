/**
 * Writes a tennis publication manifest PROPOSAL: the SHA-256 of the public tennis file, the tennis registry and the code
 * that decides what is published, and the approved sources (none by default). It authorises nothing by itself: like the
 * Markets policy, it takes effect only through an independent code-owner review (lanova/markets/PUBLICATION-AND-ACCESS.md).
 * Usage (repo root): node scripts/markets/tennis/propose_manifest.mjs [--sources id1,id2] [--check]
 */
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
const MANIFEST = 'lanova/markets/tennis/publication-manifest.json';
export const PINNED = ['lanova/markets/schema.js', 'lanova/markets/tennis/contracts.js', 'lanova/markets/tennis/rights.js', 'lanova/markets/tennis/source-registry.json', 'lanova/markets/tennis/data/tennis.json',
  'scripts/markets/tennis/build_tennis.mjs', 'scripts/markets/tennis/check_tennis.mjs', 'scripts/markets/tennis/ingest.mjs', 'scripts/markets/tennis/propose_manifest.mjs', '.gitignore',
  'lanova/markets/tennis/decision/contracts.js', 'lanova/markets/tennis/decision/engine-interface.js', 'lanova/markets/tennis/decision/approved-models.json', 'lanova/markets/tennis/decision/hash.js',
  'lanova/markets/tennis/decision/pilot/engine.js', 'lanova/markets/tennis/decision/pilot/gate.js', 'lanova/markets/tennis/decision/pilot/MANIFEST.json', 'lanova/markets/tennis/decision/pilot/vendor/model.js', 'lanova/markets/tennis/decision/pilot/vendor/walkthrough.js'];
const old = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : null, i = process.argv.indexOf('--sources');
const approvedSources = (i > 0 ? process.argv[i + 1] : old?.approvedSources?.join(',') ?? '').split(',').filter(Boolean).sort();
const m = {schema: 'lanova-tennis-publication-manifest-v1', defaultDecision: 'DENY', approvedSources,
  note: 'Tennis values are published only from these sources, verified for public display in lanova/markets/tennis/source-registry.json. Empty: no tennis value is published. Any pinned file with another hash fails the gate (scripts/markets/tennis/check_tennis.mjs).',
  artifacts: Object.fromEntries(PINNED.map(f => [f, createHash('sha256').update(readFileSync(f)).digest('hex')])),
  approval: {status: 'PENDING_INDEPENDENT_REVIEW', note: 'Information only; the authoritative approval is a GitHub review by an independent code owner.'}};
const text = JSON.stringify(m, null, 1) + '\n';
if (process.argv.includes('--check')) { const same = existsSync(MANIFEST) && readFileSync(MANIFEST, 'utf8') === text; console.log(same ? 'manifest matches' : 'manifest differs'); process.exit(same ? 0 : 1); }
writeFileSync(MANIFEST, text); console.log(`manifest proposal: ${PINNED.length} pinned files, approved sources: ${approvedSources.join(', ') || 'none'} — PENDING independent review`);
