/**
 * LANOVA Markets · Tennis — publication gate (fail closed). Run in CI.
 *   1. the tennis registry is valid; no source is approved unless verified for public display;
 *   2. the public file reproduces from approved inputs, passes the contracts with publication rights, and every
 *      pinned file has the SHA-256 of the publication manifest (approval itself is a GitHub review, as for Markets);
 *   3. no tracked file outside the public file and the fictional fixtures holds a tennis dataset; fixtures are marked
 *      fictional; no tracked file carries a value from a source whose rights are not verified (restricted data such as
 *      the ATP research dataset can never be committed);
 *   4. .private/ (where restricted datasets may be written locally) is git-ignored;
 *   5. decision workspaces: no tracked file holds a PRIVATE workspace (a real player's ranking, protected-ranking or
 *      financial data); only hypothetical workspaces, permanently labelled, under the fixtures; the approved-model
 *      registry is valid (no model output can be shown without an approved model).
 * Usage (repo root): node scripts/markets/tennis/check_tennis.mjs
 */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkRegistry} from '../../../lanova/markets/schema.js';
import {TENNIS_SCHEMA, validateDataset} from '../../../lanova/markets/tennis/contracts.js';
import {publicationProblems} from '../../../lanova/markets/tennis/rights.js';
import {build, OUT, MANIFEST, T} from './build_tennis.mjs';
import {WORKSPACE_SCHEMA, validateWorkspace} from '../../../lanova/markets/tennis/decision/contracts.js';
import {registryProblems} from '../../../lanova/markets/tennis/decision/engine-interface.js';

export const FIXTURES = 'tests/fixtures/tennis/';
export function checkTennis({read = p => readFileSync(p), tracked = () => execFileSync('git', ['ls-files', '-z']).toString().split('\0').filter(Boolean), ignored = p => { try { execFileSync('git', ['check-ignore', '-q', '--no-index', p]); return true; } catch { return false; } }} = {}) {
  const problems = [], txt = p => read(p).toString('utf8'), sha = b => createHash('sha256').update(b).digest('hex');
  let sources; try { sources = checkRegistry(JSON.parse(txt(`${T}/source-registry.json`))); } catch (e) { return {problems: [e.message]}; }
  const manifest = JSON.parse(txt(MANIFEST));
  for (const id of manifest.approvedSources) { const s = sources.get(id); if (!s || s.rights.status !== 'verified' || !s.rights.permittedUses.includes('public-display')) problems.push(`manifest approves ${id}, which is not verified for public display`); }
  const b = build(p => txt(p)); problems.push(...b.problems);
  if (txt(OUT) !== b.text) problems.push(`${OUT}: does not reproduce from approved inputs`);
  const pub = JSON.parse(txt(OUT));
  if (pub.players.length) problems.push(...validateDataset(pub, sources).map(x => `${OUT}: ${x}`), ...publicationProblems(pub, sources, manifest.approvedSources).map(x => `${OUT}: ${x}`));
  for (const [f, h] of Object.entries(manifest.artifacts)) { let got = null; try { got = sha(read(f)); } catch {} if (got !== h) problems.push(`${f}: SHA-256 differs from the publication manifest`); }
  const restricted = [...sources.values()].filter(s => s.rights.status !== 'verified').map(s => s.id);
  for (const f of tracked()) {
    if (!/\.(json|csv|tsv|txt|js|mjs)$/i.test(f) || f.startsWith('node_modules/')) continue;
    let t; try { t = txt(f); } catch { continue; }
    if (f.endsWith('.json') && t.includes(TENNIS_SCHEMA)) {
      let o = null; try { o = JSON.parse(t); } catch {}
      if (o?.schema === TENNIS_SCHEMA) {
        if (f.startsWith(FIXTURES)) { if (o.fixture !== true || !/FICTIONAL/.test(o.notice ?? '')) problems.push(`${f}: a fixture dataset must be marked fictional`); }
        else if (f !== OUT && !f.startsWith(`${T}/data/inputs/`)) problems.push(`${f}: tennis dataset outside the public file, its approved inputs and the fixtures`);
        else if (o.fixture) problems.push(`${f}: fixture data in the public tennis data`);
      }
    }
    if (t.includes(WORKSPACE_SCHEMA) && /\.json$/i.test(f)) {
      let o = null; try { o = JSON.parse(t); } catch {}
      if (o?.schema === WORKSPACE_SCHEMA) {
        if (o.classification !== 'hypothetical') problems.push(`${f}: a ${o.classification ?? 'unclassified'} decision workspace may never be committed (player data stays on the player's device)`);
        else if (!f.startsWith(FIXTURES)) problems.push(`${f}: hypothetical workspaces live under ${FIXTURES} only`);
        else problems.push(...validateWorkspace(o).map(x => `${f}: ${x}`));
      }
    }
    if (/"classification"\s*:\s*"private"/.test(t) && !/\.(mjs|js)$/i.test(f)) problems.push(`${f}: carries a private classification`);
    if (f.startsWith(FIXTURES) || f === `${T}/source-registry.json`) continue;
    for (const id of restricted) if (new RegExp(`"id"\\s*:\\s*"${id}"`).test(t) && /"value"\s*:\s*(?!null)/.test(t)) problems.push(`${f}: carries values attributed to restricted source ${id}`);
  }
  if (!ignored('.private/x.json')) problems.push('.private/ is not git-ignored');
  try { problems.push(...registryProblems(JSON.parse(txt(`${T}/decision/approved-models.json`))).map(x => `approved models: ${x}`)); } catch (e) { problems.push(`approved models: ${e.message}`); }
  return {problems, players: pub.players.length, status: pub.status};
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = checkTennis();
  if (r.problems.length) { console.error(`FAIL tennis publication gate:\n- ${r.problems.join('\n- ')}`); process.exit(1); }
  console.log(`PASS tennis publication gate: ${r.status} (${r.players} players); no restricted value in any tracked file; fixtures marked fictional`);
}
