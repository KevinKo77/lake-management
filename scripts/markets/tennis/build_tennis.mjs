/**
 * LANOVA Markets · Tennis — builds the PUBLIC tennis data file from approved inputs only.
 * Approved inputs are datasets under lanova/markets/tennis/data/inputs/ whose every value comes from a source approved
 * by lanova/markets/tennis/publication-manifest.json and verified for public display. Today there is none: commercial
 * publication rights of the ATP research dataset are unresolved, so the public file holds no player, only the status.
 * Usage (repo root): node scripts/markets/tennis/build_tennis.mjs [--check]
 */
import {readFileSync, writeFileSync, readdirSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {checkRegistry} from '../../../lanova/markets/schema.js';
import {TENNIS_SCHEMA, validateDataset} from '../../../lanova/markets/tennis/contracts.js';
import {publicationProblems} from '../../../lanova/markets/tennis/rights.js';

export const T = 'lanova/markets/tennis', OUT = `${T}/data/tennis.json`, MANIFEST = `${T}/publication-manifest.json`, INPUTS = `${T}/data/inputs`;
export function build(read = p => readFileSync(p, 'utf8')) {
  const sources = checkRegistry(JSON.parse(read(`${T}/source-registry.json`))), manifest = JSON.parse(read(MANIFEST));
  const inputs = existsSync(INPUTS) ? readdirSync(INPUTS).filter(f => f.endsWith('.json')).sort() : [], problems = [];
  const merged = {schema: TENNIS_SCHEMA, asOf: null, players: [], tournaments: [], rankings: [], matches: [], matchesProvenance: null};
  for (const f of inputs) {
    const ds = JSON.parse(read(`${INPUTS}/${f}`)), pr = [...validateDataset(ds, sources), ...publicationProblems(ds, sources, manifest.approvedSources)];
    if (pr.length) { problems.push(...pr.map(x => `${f}: ${x}`)); continue; }
    merged.asOf = [merged.asOf, ds.asOf].filter(Boolean).sort().at(-1); for (const k of ['players', 'tournaments', 'rankings', 'matches']) merged[k].push(...ds[k]); merged.matchesProvenance ??= ds.matchesProvenance;
  }
  const out = {...merged, status: merged.players.length ? 'published' : 'no tennis data published',
    reason: merged.players.length ? null : 'No tennis source has verified publication rights yet: the ATP Top 300 research dataset (commercial rights unresolved) is kept out of this repository. Profiles, rankings, results and prize money appear here only once a source is verified and approved.',
    pendingSources: [...sources.values()].filter(s => s.rights.status !== 'verified').map(s => s.id)};
  return {out, problems, text: JSON.stringify(out, null, 1) + '\n'};
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const {out, problems, text} = build();
  if (problems.length) { console.error(`REFUSED: ${problems.join('; ')}`); process.exit(1); }
  if (process.argv.includes('--check')) { const same = existsSync(OUT) && readFileSync(OUT, 'utf8') === text; console.log(same ? 'tennis data reproduced exactly' : 'tennis data differ'); process.exit(same ? 0 : 1); }
  writeFileSync(OUT, text); console.log(`${OUT}: ${out.status} (${out.players.length} players)`);
}
