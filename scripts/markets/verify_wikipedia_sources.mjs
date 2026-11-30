/**
 * Independent source verification of the Wikipedia-derived results (second implementation, separate from
 * verify_wikipedia_results.py: other language, other parser, works only from committed bytes, no network).
 *
 * From the committed revisions (lanova/markets/data/sources/wikipedia/*.wikitext) and the retrieval log (retrievals.json):
 *   1. recomputes SHA-1 and SHA-256 of each revision file and requires: SHA-1 = the SHA-1 MediaWiki published for the
 *      revision; every logged retrieval has the same bytes (SHA-256, size); the hashes recorded in
 *      inputs/wikipedia-results-evidence.json are the same;
 *   2. parses each results matrix line by line ({{#invoke:sports results}}: name_XXX / match_XXX_YYY);
 *   3. reconciles every Wikipedia-sourced record of the pinned input (resultOrigin "wikipedia") against its cell; a club
 *      is matched by its Wikipedia title, or by an alias given for the SAME Wikidata QID in the verified Spain registry;
 *   4. compares the outcome with the evidence file, row by row.
 * Output: lanova/markets/data/inputs/wikipedia-source-verification.json (byte-for-byte reproducible).
 * Usage (repo root): node scripts/markets/verify_wikipedia_sources.mjs [--check]
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const D = 'lanova/markets/data';
export const RECORD = `${D}/inputs/wikipedia-source-verification.json`;
const PAGE_OF = {'en-premier-league|2026/27': 'epl2627', 'es-laliga|2024/25': 'll2425'};
const h = (alg, b) => createHash(alg).update(b).digest('hex');

/** Line-by-line reading of a sports-results matrix: {names: abbr → link target, cells: "H_A" → [h, a] | null, line: "H_A" → line no}. */
export function readMatrix(text) {
  const names = {}, cells = {}, line = {};
  text.split('\n').forEach((l, i) => {
    let m = /^\s*\|\s*name_([A-Z0-9]+)\s*=(.*)$/.exec(l);
    if (m) { const link = /\[\[([^\]|]+)/.exec(m[2]); if (link) names[m[1]] = link[1].trim().replaceAll('_', ' '); return; }
    m = /^\s*\|\s*match_([A-Z0-9]+)_([A-Z0-9]+)\s*=(.*)$/.exec(l);
    if (!m) return;
    let v = m[3].replace(/<ref[^>]*\/>/g, '').replace(/<ref.*?<\/ref>/g, '').replace(/<!--.*?-->/g, '').trim();
    const label = /^\[\[[^\]]*\|([^\]]*)\]\]$/.exec(v); if (label) v = label[1].trim();
    const s = /^(\d+)\s*[–-]\s*(\d+)$/.exec(v);
    cells[`${m[1]}_${m[2]}`] = s ? [Number(s[1]), Number(s[2])] : null; line[`${m[1]}_${m[2]}`] = i + 1;
  });
  return {names, cells, line};
}

export function verifySources(read = p => readFileSync(p)) {
  const J = p => JSON.parse(read(p).toString('utf8')), problems = [];
  const log = J(`${D}/sources/wikipedia/retrievals.json`), ev = J(`${D}/inputs/wikipedia-results-evidence.json`), input = J(`${D}/inputs/ofb-results-2012-2027.cc-by-sa.json`);
  const es = J('lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json'), alias = new Map(es.clubs.map(c => [c.wikidataQid, new Set([c.name, ...(c.aliases ?? [])])]));
  const ix = Object.fromEntries(input.columns.map((c, i) => [c, i])), evRow = new Map(ev.rows.map(r => [r.matchId, r]));
  const docs = [], byKey = {};
  for (const r of log.revisions) {
    const bytes = read(r.file), sha1 = h('sha1', bytes), sha256 = h('sha256', bytes), evDoc = ev.documents.find(d => d.revid === r.revid);
    const checks = {
      sha1EqualsMediaWiki: sha1 === r.mediawikiSha1 && sha1 === r.selection?.answer?.sha1,
      sizeEqualsMediaWiki: bytes.length === r.size && bytes.length === r.selection?.answer?.size,
      selectionNamesThisRevision: r.selection?.answer?.revid === r.revid,
      retrievalsIdentical: r.retrievals.length >= 2 && r.retrievals.every(x => x.httpStatus === 200 && x.sha256 === sha256 && x.sha1 === sha1 && x.bytes === bytes.length),
      evidenceHashesEqual: !!evDoc && evDoc.wikitextSha256 === sha256 && evDoc.mediawikiSha1 === sha1 && evDoc.timestamp === r.timestamp,
    };
    for (const [k, ok] of Object.entries(checks)) if (!ok) problems.push(`revision ${r.revid}: ${k} failed`);
    docs.push({revid: r.revid, page: r.page, file: r.file, bytes: bytes.length, sha1, sha256, retrievals: r.retrievals.length, routes: [...new Set(r.retrievals.map(x => x.route.replace(/, second retrieval$/, '')))], checks});
    byKey[r.key] = {r, matrix: readMatrix(bytes.toString('utf8'))};
  }
  const rows = [];
  for (const m of input.matches) {
    if (m[ix.resultOrigin] !== 'wikipedia') continue;
    const key = PAGE_OF[`${m[ix.competition]}|${m[ix.season]}`], page = byKey[key], id = m[ix.matchId], rec = [m[ix.homeGoals], m[ix.awayGoals]];
    if (!page) { problems.push(`match ${id}: no committed revision for ${m[ix.competition]} ${m[ix.season]}`); rows.push({matchId: id, confirmed: false}); continue; }
    const via = [], abbr = title => {
      for (const [ab, t] of Object.entries(page.matrix.names)) if (t === title) return ab;
      const q = input.clubs[title]?.wikidataQid;
      for (const [ab, t] of Object.entries(page.matrix.names)) if (q && alias.get(q)?.has(t)) { via.push(`${t} = ${title} (${q})`); return ab; }
      return null;
    };
    const ha = abbr(m[ix.home]), aa = abbr(m[ix.away]), cell = ha && aa ? `${ha}_${aa}` : null, score = cell ? page.matrix.cells[cell] ?? null : null;
    const confirmed = !!score && score[0] === rec[0] && score[1] === rec[1];
    const e = evRow.get(id), evidenceAgrees = !!e && e.agrees === confirmed && e.locator === (cell && `match_${cell}`) && e.document === `wikipedia:${page.r.lang}:${page.r.page}@${page.r.revid}`;
    if (!confirmed) problems.push(`match ${id}: ${m[ix.home]} v ${m[ix.away]} ${rec} not confirmed by revision ${page.r.revid} (cell ${cell}: ${score})`);
    if (!evidenceAgrees) problems.push(`match ${id}: the evidence file differs from the independent reconciliation`);
    rows.push({matchId: id, revid: page.r.revid, cell: cell && `match_${cell}`, line: cell ? page.matrix.line[cell] ?? null : null, scoreInRevision: score, scoreInRecord: rec, confirmed, evidenceAgrees, ...(via.length ? {nameMatch: via} : {})});
  }
  rows.sort((a, b) => a.matchId - b.matchId);
  const record = {schema: 'lanova-wikipedia-source-verification-v1', method: 'scripts/markets/verify_wikipedia_sources.mjs — independent of verify_wikipedia_results.py; from committed bytes only',
    revisions: docs, summary: {records: rows.length, confirmed: rows.filter(r => r.confirmed).length, evidenceAgrees: rows.filter(r => r.evidenceAgrees).length, problems}, rows};
  return {record, text: JSON.stringify(record, null, 1) + '\n', problems};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const {text, problems, record} = verifySources();
  if (process.argv.includes('--check')) {
    let same = false; try { same = readFileSync(RECORD, 'utf8') === text; } catch {}
    console.log(same ? 'source verification reproduced exactly' : 'source verification differs'); process.exit(same && !problems.length ? 0 : 1);
  }
  writeFileSync(RECORD, text);
  console.log(`${record.summary.records} Wikipedia-sourced records: ${record.summary.confirmed} confirmed by the exact revision bytes, ${record.summary.evidenceAgrees} agree with the evidence file; problems: ${problems.length ? problems.join('; ') : 'none'}`);
  process.exit(problems.length ? 1 : 0);
}
