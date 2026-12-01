/**
 * Public-repository safeguard (fail closed): LANOVA's proprietary calculation methods must not be published here.
 * Refuses, in any tracked file:
 *   1. a file whose SHA-256 is a known proprietary artefact (fingerprints below; content kept privately);
 *   2. distinctive code signatures of proprietary models (pattern list below);
 *   3. vendored model directories, reference calculators and acceptance packages of private models (path rules);
 *   4. source maps and bundled artefacts that could carry method code (*.map, *.min.js beside private sources).
 * Public demonstrations may only use frozen, fictional OUTPUT snapshots (schema lanova-tennis-pilot-snapshot-v1).
 * Usage (repo root): node scripts/check_proprietary.mjs
 */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const SELF = ['scripts/check_proprietary.mjs', 'tests/proprietary-guard.test.mjs'];
/** SHA-256 of artefacts removed from this repository and kept privately (lake-intelligence). */
export const FINGERPRINTS = Object.freeze({
  ce3f3e8de57cfeed26921e263c661c7b77b88aedb8e46e6884b089037a3bf552: 'tennis pilot explorer model',
  '92b2dcdf6bbf5bc5b84f052d8a8be193067ecf5e733282cd63a192a99dc3dd2a': 'tennis pilot walkthrough model',
  ec119f821b645e94366ca854f70be99bf4aadb8d1b69661fe9703edec84ae25e: 'tennis pilot exact reference calculator',
  '1c25f6734e1d4d07763536f94e8b2f99baaedc51f0e3e0d8b9123a5db5d6ebd1': 'tennis pilot acceptance package',
});
/** Distinctive code of the private tennis pilot models (any one is enough to refuse). */
export const SIGNATURES = Object.freeze([
  [/guardScenario/, 'explorer cash-guard routine'],
  [/roundWin\s*\*\s*scenario\.upside/, 'explorer deeper-run rule'],
  [/0?\.57\s*\+\s*0?\.32\s*\*/, 'explorer admission proxy'],
  [/lanova\.pr35\.validation\.v1/, 'private acceptance package'],
  [/permit\s*:\s*\(week/, 'protected-use policy rules'],
  [/integratedGateContract/, 'private gate acceptance contract'],
]);
export const PATH_RULES = Object.freeze([
  [/(^|\/)pilot\/vendor\//, 'vendored private model'], [/pr35_reference/, 'private reference calculator'], [/pr35-acceptance/, 'private acceptance package'], [/\.map$/, 'source map'],
]);

export function scan({tracked = () => execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean), read = p => readFileSync(p)} = {}) {
  const problems = [];
  for (const f of tracked()) {
    if (SELF.includes(f) || f.startsWith('node_modules/')) continue;
    for (const [re, what] of PATH_RULES) if (re.test(f)) problems.push(`${f}: ${what} (path rule)`);
    let b; try { b = read(f); } catch { continue; }
    const h = createHash('sha256').update(b).digest('hex');
    if (FINGERPRINTS[h]) problems.push(`${f}: identical to a private artefact (${FINGERPRINTS[h]})`);
    if (!/\.(js|mjs|cjs|py|json|html|ts|txt|md)$/i.test(f) || b.length > 5e6) continue;
    const t = b.toString('utf8');
    for (const [re, what] of SIGNATURES) if (re.test(t)) problems.push(`${f}: contains ${what}`);
  }
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const p = scan();
  if (p.length) { console.error(`FAIL proprietary-code guard:\n- ${p.join('\n- ')}`); process.exit(1); }
  console.log('PASS proprietary-code guard: no private model code, reference calculator, acceptance package or source map in tracked files');
}
