/**
 * LANOVA Markets · Tennis — ingestion and validation pipeline.
 *
 * Reads a players table (CSV or JSON rows) with a column mapping, builds a lanova-tennis-dataset-v1 (players with
 * identity, birth date, sporting nationality, prize money; one dated ranking snapshot), validates it against the
 * contracts, and writes the dataset plus a validation report. Every value is a data point carrying the source id,
 * the exact input file (SHA-256) and its row.
 *
 * PRIVACY / RIGHTS GUARD (fail closed): when the source does not have publication rights "verified" in the tennis
 * registry, the output must be written OUTSIDE this git repository or under its git-ignored .private/ folder;
 * anything else is refused before reading. Restricted data are never written where they could be committed.
 *
 * Usage (repo root):
 *   node scripts/markets/tennis/ingest.mjs --input FILE --mapping FILE --source SOURCE_ID --as-of YYYY-MM-DD --out DIR
 *        [--registry FILE] [--fixture]
 * The mapping (JSON) names the input columns: {"tour":"ATP","columns":{"tourId":..,"name":..,"birthDate":..,
 * "nationality":..,"rank":..,"points":..,"prizeYtd":..,"prizeCareer":..,"wikidataQid":..},"prizeCurrency":"USD",
 * "prizeYear":2026}. A column left out yields unavailable values, never a default.
 */
import {readFileSync, writeFileSync, mkdirSync, realpathSync, existsSync} from 'node:fs';
import {resolve, relative, sep, isAbsolute, dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkRegistry, unavailable} from '../../../lanova/markets/schema.js';
import {TENNIS_SCHEMA, playerId, validateDataset, ageOn} from '../../../lanova/markets/tennis/contracts.js';
import {publicView, availability} from '../../../lanova/markets/tennis/rights.js';

export const REGISTRY = 'lanova/markets/tennis/source-registry.json';

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(x => x !== ''));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/** Where may a dataset from this source be written? Throws when restricted data would land inside the repository. */
export function assertOutputAllowed(out, sourceRights, repoRoot) {
  if (sourceRights === 'verified') return;
  const abs = resolve(out), root = realpathSync(repoRoot);
  let real = abs; for (let p = abs; ; p = dirname(p)) { if (existsSync(p)) { real = resolve(realpathSync(p), relative(p, abs)); break; } if (dirname(p) === p) break; }
  const rel = relative(root, real), inside = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  if (inside && !(rel === '.private' || rel.startsWith(`.private${sep}`))) throw new Error(`source rights "${sourceRights}": refusing to write restricted data inside the repository (${rel || '.'}); use a path outside it or under .private/ (git-ignored)`);
  if (inside) { let ignored = false; try { execFileSync('git', ['-C', root, 'check-ignore', '-q', real]); ignored = true; } catch {} if (!ignored) throw new Error('.private/ is not git-ignored here: refusing'); }
}

export function ingest({rows, inputBytes, inputName, mapping, source, sources, asOf, fixture = false}) {
  const src = sources.get(source); if (!src) throw new Error(`unknown source ${source}`);
  const tour = mapping.tour, col = mapping.columns ?? {}, read = asOf, sha = createHash('sha256').update(inputBytes).digest('hex');
  const doc = {id: `input:${source}:${sha.slice(0, 12)}`, path: inputName, sha256: sha};
  const dp = (metric, value, i, extra = {}) => (value === null ? unavailable({metric, unit: extra.unit ?? null, currency: extra.currency ?? null, period: extra.period ?? {label: `as of ${asOf}`}, reason: `not in the input (${extra.column ?? col[metric] ? `column "${extra.column ?? col[metric]}" empty` : 'no column mapped'})`, pendingSources: [], read})
    : {metric, value, unit: extra.unit ?? null, currency: extra.currency ?? null, ...(extra.accountingBasis ? {accountingBasis: extra.accountingBasis} : {}), nature: extra.nature ?? 'OBSERVED', quality: 'SINGLE_SOURCE',
      period: extra.period ?? {label: `as of ${asOf}`, end: asOf}, updated: {read, sourceDate: asOf}, source: {id: source, ref: `${inputName}, row ${i + 2}`},
      evidence: {document: doc, locator: {row: i + 2, column: extra.column ?? col[metric] ?? null}, transformation: extra.transformation ?? 'copied as given'}, rights: {status: src.rights.status, licence: src.licence ?? null}});
  const cell = (r, k) => { const c = col[k]; const v = c ? String(r[c] ?? '').trim() : ''; return v === '' ? null : v; };
  const num = v => (v === null ? null : Number(String(v).replace(/[$€£,\s]/g, '')));
  const problems = [], players = [], entries = [];
  rows.forEach((r, i) => {
    const tid = cell(r, 'tourId')?.toUpperCase() ?? null;
    if (!tid) { problems.push(`row ${i + 2}: no ${tour} id — row skipped (identity is never guessed from a name)`); return; }
    const id = playerId(tour, tid), money = (k, period) => { const v = num(cell(r, k)); return dp(k === 'prizeYtd' ? 'prizeMoneyYtd' : 'prizeMoneyCareer', Number.isFinite(v) ? v : null, i, {unit: 'money', currency: mapping.prizeCurrency, nature: 'REPORTED', period, column: col[k],
      accountingBasis: 'official prize money as published by the tour: gross, before tax and expenses, singles and doubles combined unless stated; not income', transformation: 'copied as given (thousands separators removed)'}); };
    const bd = cell(r, 'birthDate'), nat = cell(r, 'nationality')?.toUpperCase() ?? null;
    players.push({id, tour, tourId: tid, name: cell(r, 'name'), wikidataQid: cell(r, 'wikidataQid'),
      identity: dp('identity', `${tour}:${tid}`, i, {column: col.tourId, transformation: 'tour id and name copied as given'}),
      birthDate: dp('birthDate', bd, i), nationality: dp('nationality', nat, i, {transformation: 'sporting nationality as listed by the source (not citizenship)'}),
      ageAsOf: bd ? {metric: 'age', value: ageOn(bd, asOf), unit: 'years', nature: 'DERIVED', quality: 'SINGLE_SOURCE', method: `completed years between birthDate and ${asOf}`, period: {label: `on ${asOf}`, end: asOf}, updated: {read}, source: {id: source, ref: `${inputName}, row ${i + 2}`}, evidence: {document: doc, locator: {row: i + 2, column: col.birthDate}, transformation: 'age on the as-of date from the birth date'}} : null,
      prizeMoney: {ytd: money('prizeYtd', {label: `${mapping.prizeYear} year to date (as of ${asOf})`, start: `${mapping.prizeYear}-01-01`, end: asOf}), career: money('prizeCareer', {label: `career to ${asOf}`, end: asOf})}});
    const rank = num(cell(r, 'rank')), points = num(cell(r, 'points'));
    if (Number.isInteger(rank)) entries.push({player: id, rank, points: Number.isInteger(points) ? points : null});
  });
  const rankingDp = entries.length ? {...dp('ranking', `${tour} ranking ${asOf}`, -1), source: {id: source, ref: `${inputName}, rank and points columns`}, evidence: {document: doc, locator: {columns: [col.rank, col.points]}, transformation: 'rank and points copied as given'}} : null;
  const ds = {schema: TENNIS_SCHEMA, asOf, ...(fixture ? {fixture: true} : {}), sources: [source], players, tournaments: [], matches: [], matchesProvenance: null,
    rankings: entries.length ? [{tour, date: asOf, entries, provenance: rankingDp}] : []};
  if (entries.some(e => e.points === null)) { problems.push('ranking rows without points: the snapshot is refused (missing points are never set to 0)'); ds.rankings = []; }
  problems.push(...validateDataset(ds, sources, {structureOnly: true}));
  const {view} = publicView(ds, sources);
  return {dataset: ds, report: {schema: 'lanova-tennis-ingest-report-v1', source, sourceRights: src.rights.status, input: doc, asOf, rows: rows.length, players: players.length, problems,
    publicView: availability(view), note: src.rights.status === 'verified' ? 'publishable after review of the tennis publication manifest' : 'restricted: nothing from this dataset may be published or committed'}};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const need = ['--input', '--mapping', '--source', '--as-of', '--out']; for (const k of need) if (!arg(k)) { console.error(`missing ${k}`); process.exit(2); }
  const sources = checkRegistry(JSON.parse(readFileSync(arg('--registry') ?? REGISTRY, 'utf8')));
  const src = sources.get(arg('--source')); if (!src) { console.error(`unknown source ${arg('--source')}`); process.exit(2); }
  try { assertOutputAllowed(arg('--out'), src.rights.status, '.'); } catch (e) { console.error(`REFUSED: ${e.message}`); process.exit(3); }
  const bytes = readFileSync(arg('--input')), text = bytes.toString('utf8');
  const rows = arg('--input').endsWith('.json') ? JSON.parse(text) : parseCsv(text);
  const {dataset, report} = ingest({rows, inputBytes: bytes, inputName: arg('--input').split(/[\\/]/).pop(), mapping: JSON.parse(readFileSync(arg('--mapping'), 'utf8')), source: arg('--source'), sources, asOf: arg('--as-of'), fixture: process.argv.includes('--fixture')});
  mkdirSync(arg('--out'), {recursive: true});
  writeFileSync(`${arg('--out')}/dataset.json`, JSON.stringify(dataset, null, 1) + '\n'); writeFileSync(`${arg('--out')}/report.json`, JSON.stringify(report, null, 1) + '\n');
  console.log(`${report.players} players from ${report.rows} rows; ${report.problems.length} problem(s)${report.problems.length ? `: ${report.problems.slice(0, 5).join('; ')}` : ''}; rights ${report.sourceRights}; public view: ${report.publicView.players.shown} shown, ${report.publicView.players.withheld} withheld`);
  process.exit(report.problems.length ? 1 : 0);
}
