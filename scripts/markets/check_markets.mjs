/**
 * Markets publication check (CI job): re-validates the PUBLISHED Markets files independently of the build.
 *   - every data point (any object with "metric" and "nature") passes lanova/markets/schema.js against the registry:
 *     no value from a source whose rights are not "verified", no SIMULATED value, money with currency and basis;
 *   - financial data: every non-null value must be REPORTED from a verified source (today: none is non-null);
 *   - the feed only lists items from verified sources;
 *   - the files have the SHA-256 the manifest records (no hand edit after the build).
 * Usage (repo root): node scripts/markets/check_markets.mjs
 */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkRegistry, validateDatapoint} from '../../lanova/markets/schema.js';

const D = 'lanova/markets/data', J = f => JSON.parse(readFileSync(`${D}/${f}`, 'utf8'));
export function checkMarkets(read = f => readFileSync(`${D}/${f}`, 'utf8')) {
  const P = f => JSON.parse(read(f)), sources = checkRegistry(P('source-registry.json')), problems = [];
  let count = 0, nonNull = 0;
  const walk = (o, where) => {
    if (!o || typeof o !== 'object') return;
    if ('metric' in o && 'nature' in o) { count++; if (o.value !== null) nonNull++; for (const p of validateDatapoint(o, sources)) problems.push(`${where}: ${p}`); return; }
    for (const [k, v] of Object.entries(o)) walk(v, `${where}/${k}`);
  };
  for (const f of ['clubs.cc-by-sa.json', 'standings.cc-by-sa.json', 'financials.json']) walk(P(f), f);
  for (const c of P('financials.json').clubs) for (const m of Object.values(c.metrics)) if (m.value !== null && m.nature !== 'REPORTED') problems.push(`financials ${c.club}.${m.metric}: only REPORTED values may be published`);
  for (const it of P('feed.json').items) if (sources.get(it.source?.id)?.rights.status !== 'verified') problems.push(`feed item ${it.id}: source rights not verified`);
  const man = P('manifest.json');
  for (const [path, h] of Object.entries(man.outputs)) { const f = path.replace(`${D}/`, ''); if (f === 'manifest.json') continue; if (createHash('sha256').update(read(f)).digest('hex') !== h) problems.push(`${f}: differs from the manifest (edited after the build?)`); }
  return {datapoints: count, withValue: nonNull, problems};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = checkMarkets();
  if (r.problems.length) { console.error(`FAIL markets check: ${r.problems.length} problem(s)\n` + r.problems.slice(0, 20).join('\n')); process.exit(1); }
  console.log(`PASS markets check: ${r.datapoints} data points validated (${r.withValue} with a value, all from rights-verified sources); manifest hashes match`);
}
