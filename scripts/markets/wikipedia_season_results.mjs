/**
 * Results of a season that the OpenFootballBase release does not hold, read from the results matrix
 * ({{#invoke:Sports results}}: |name_XXX= and |match_XXX_YYY=) of the committed Wikipedia season revision
 * (CC BY-SA 4.0, the same approved source as the season tables). Used only to fill a season absent from the release:
 * it never replaces or completes a season the release has.
 * A club is matched to a release title exactly, through the Wikidata entity whose English Wikipedia sitelink is the
 * linked page (the pinned CC0 extract), or by the same title up to punctuation when unique among the release clubs.
 * A club that the release never lists is accepted only through its Wikidata entity (identity from the extract).
 * Second source: when a committed openfootball file covers the season (sources/openfootball/, CC0, cross-check only),
 * every result must equal it; a single difference or unmatched fixture makes the page unusable.
 * Fail closed: a page with an unmatched club, a missing or unreadable cell, or a club count that is not the
 * competition's is unusable, and none of its results is used.
 * Output: lanova/markets/data/inputs/wikipedia-season-results.json (reproducible from committed bytes; no network).
 * Independent re-verification: scripts/markets/verify_wikipedia_season_results.py.
 * Usage (repo root): node scripts/markets/wikipedia_season_results.mjs [--check]
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const D = 'lanova/markets/data', LOG = `${D}/sources/wikipedia/retrievals.json`;
export const OUT = `${D}/inputs/wikipedia-season-results.json`;
const fold = s => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const OF = `${D}/sources/openfootball/england/retrievals.json`;
// openfootball club names drop or keep "FC"/"AFC" ("Reading FC", "Burton Albion"): compared without them
const ofFold = s => fold(s.replace(/\b(A\.?F\.?C|F\.?C)\b\.?/g, ''));

/** Results of an openfootball league file: [{home, away, hg, ag, line}] (full-time score; half-time in brackets ignored). */
export function readOpenfootball(text) {
  const out = [];
  text.split('\n').forEach((l, i) => { const m = /^\s*(?:\d{1,2}[:.]\d{2}\s+)?(\S.*?)\s{2,}(\d+)-(\d+)(?:\s*\(\d+-\d+\))?\s{2,}(\S.*?)\s*$/.exec(l); if (m) out.push({home: m[1].trim(), away: m[4].trim(), hg: Number(m[2]), ag: Number(m[3]), line: i + 1}); });
  return out;
}

/** The results matrix of a page: club links by code and the score of every cell (null when not a score). */
export function readResultsMatrix(text) {
  const start = text.search(/\{\{#invoke:\s*sports results/i);
  if (start < 0) return null;
  let depth = 0, end = text.length;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { depth++; i++; } else if (text[i] === '}' && text[i + 1] === '}') { depth--; i++; if (depth === 0) { end = i + 1; break; } }
  }
  const body = text.slice(start, end).replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '');
  // codes may hold any character but "_", "=", "|" and spaces (e.g. "B&HA"); a cell key is split at the "_" that leaves two known codes
  const names = {}, raw = [], cells = {};
  for (const line of body.split('\n')) {
    const n = /^\s*\|\s*name_([^\s_=|]+)\s*=\s*(.*)$/.exec(line);
    if (n) { const l = /\[\[([^\]|]+)/.exec(n[2]); names[n[1]] = l ? l[1].trim().replaceAll('_', ' ') : null; continue; }
    const c = /^\s*\|\s*match_([^\s=|]+)\s*=\s*(.*)$/.exec(line);
    if (c) raw.push([c[1], c[2]]);
  }
  for (const [key, val] of raw) {
    const splits = [...key.matchAll(/_/g)].map(m => [key.slice(0, m.index), key.slice(m.index + 1)]).filter(([h, a]) => h in names && a in names);
    if (splits.length !== 1) continue;
    let v = val.trim(); const piped = /^\[\[[^|\]]*\|([^\]]*)\]\]/.exec(v); if (piped) v = piped[1];
    const s = /^(\d+)\s*[–-]\s*(\d+)$/.exec(v.trim()); cells[`${splits[0][0]}_${splits[0][1]}`] = s ? [Number(s[1]), Number(s[2])] : null;
  }
  return {names, cells};
}

export function seasonResults(read = p => readFileSync(p)) {
  const J = p => JSON.parse(read(p).toString('utf8'));
  const log = J(LOG), input = J(`${D}/inputs/ofb-results-2012-2027.cc-by-sa.json`), wd = J(`${D}/inputs/wikidata-clubs.cc0.json`).entities, comps = J(`${D}/competitions.json`).competitions;
  const ix = Object.fromEntries(input.columns.map((c, i) => [c, i])), titles = Object.keys(input.clubs);
  const byQid = new Map(Object.values(input.clubs).filter(c => c.wikidataQid).map(c => [c.wikidataQid, c.wikipediaTitle]));
  const inRelease = new Set(input.matches.map(m => `${m[ix.competition]}|${m[ix.season]}`));
  const pages = [], bySeason = new Map();
  for (const x of log.revisions.filter(x => x.competition && !inRelease.has(`${x.competition}|${x.season}`))) { const k = `${x.competition}|${x.season}`; if (!bySeason.has(k)) bySeason.set(k, []); bySeason.get(k).push(x); }
  for (const cand of bySeason.values()) {
    const parsed = cand.map(x => ({x, bytes: read(x.file)})).map(o => ({...o, mx: readResultsMatrix(o.bytes.toString('utf8'))}));
    const pick = parsed.find(o => o.mx && Object.keys(o.mx.names).length) ?? parsed[0], r = pick.x, mx = pick.mx, problems = [];
    const comp = comps.find(c => c.id === r.competition);
    const clubs = Object.entries(mx?.names ?? {}).map(([code, link]) => {
      let club = null, qid = null, via = null;
      if (link && input.clubs[link]) { club = link; qid = input.clubs[link].wikidataQid ?? null; }
      if (!club && link) {
        const ents = Object.entries(wd).filter(([, e]) => e.enwiki && (e.enwiki === link || fold(e.enwiki) === fold(link)));
        if (ents.length === 1) { const [q, e] = ents[0]; qid = q; club = byQid.get(q) ?? e.enwiki; via = `Wikidata ${q} (enwiki "${e.enwiki}")${byQid.has(q) ? '' : ', a club the release does not list'}`; }
      }
      if (!club && link) { const hits = titles.filter(t => fold(t) === fold(link)); if (hits.length === 1) { club = hits[0]; qid = input.clubs[club].wikidataQid ?? null; via = `same title up to punctuation ("${link}")`; } }
      if (!club) problems.push(`${code}: "${link}" is not identified (no release title or Wikidata entity)`);
      return {code, link, club, wikidataQid: qid, ...(via ? {matchedVia: via} : {})};
    });
    const matches = [], links = [];   // links: the two linked page titles of each result (for the second source)
    for (const h of clubs) for (const a of clubs) {
      if (h.code === a.code) continue;
      const locator = `match_${h.code}_${a.code}`, s = mx?.cells[`${h.code}_${a.code}`];
      if (!s) { problems.push(`${locator}: no score in the revision`); continue; }
      links.push([h.link, a.link]);
      matches.push({matchId: `wikipedia:${r.competition}:${r.season}:${h.code}-${a.code}`, home: h.club, away: a.club, homeGoals: s[0], awayGoals: s[1], locator});
    }
    // second source (cross-check only)
    let crossCheck = null;
    const of = (() => { try { return J(OF).files.find(f => f.competition === r.competition && f.season === r.season) ?? null; } catch { return null; } })();
    if (of) {
      const b = read(of.file), sha = createHash('sha256').update(b).digest('hex'), rows = readOpenfootball(b.toString('utf8'));
      const key = (h, a) => `${ofFold(h)}|${ofFold(a)}`, idx = new Map(), dup = new Set();
      for (const o of rows) { const k = key(o.home, o.away); if (idx.has(k)) dup.add(k); idx.set(k, o); }
      let agree = 0; const differ = [], missing = [];
      for (const [i, m] of matches.entries()) { const k = key(...links[i]), o = idx.get(k); if (!o || dup.has(k)) { missing.push(m.locator); continue; } if (o.hg === m.homeGoals && o.ag === m.awayGoals) agree++; else differ.push({locator: m.locator, wikipedia: [m.homeGoals, m.awayGoals], openfootball: [o.hg, o.ag], line: o.line}); }
      crossCheck = {document: of.url, file: of.file, sha256: sha, recordedSha256: of.sha256, results: rows.length, agree, differ, unmatched: missing.length};
      if (sha !== of.sha256) problems.push(`openfootball file ${of.file}: SHA-256 differs from its retrieval record`);
      if (differ.length || missing.length || rows.length !== matches.length) problems.push(`second source disagrees: ${differ.length} different, ${missing.length} unmatched, ${rows.length} results in openfootball`);
    }
    if (!mx) problems.push('no results matrix in the revision');
    else if (comp && clubs.length !== comp.clubs) problems.push(`${clubs.length} clubs in the matrix, ${comp.clubs} in the competition`);
    if (new Set(clubs.map(c => c.club).filter(Boolean)).size !== clubs.filter(c => c.club).length) problems.push('two codes identified as the same club');
    pages.push({competition: r.competition, season: r.season, revid: r.revid, document: `wikipedia:en:${r.page}@${r.revid}`, url: `https://en.wikipedia.org/w/index.php?oldid=${r.revid}`, file: r.file,
      sha256: createHash('sha256').update(pick.bytes).digest('hex'), clubs, matches, crossCheck, usable: problems.length === 0, problems});
  }
  pages.sort((a, b) => a.competition.localeCompare(b.competition) || a.season.localeCompare(b.season));
  const out = {schema: 'lanova-market-wikipedia-season-results-v1', licence: 'facts extracted from CC BY-SA 4.0 Wikipedia revisions (attribution in sources/wikipedia/retrievals.json)',
    note: 'Only seasons absent from the OpenFootballBase release; results are used only from usable pages (every cell read, every club identified).', pages};
  return {out, text: JSON.stringify(out, null, 1) + '\n'};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const {out, text} = seasonResults();
  if (process.argv.includes('--check')) { let same = false; try { same = readFileSync(OUT, 'utf8') === text; } catch {} console.log(same ? 'season results reproduced exactly' : 'season results differ'); process.exit(same ? 0 : 1); }
  writeFileSync(OUT, text);
  console.log(`${out.pages.length} season(s) absent from the release: ${out.pages.filter(p => p.usable).map(p => `${p.competition} ${p.season} (${p.matches.length} results)`).join(', ') || 'none usable'}; problems: ${out.pages.flatMap(p => p.problems.map(x => `${p.competition} ${p.season} ${x}`)).join('; ') || 'none'}`);
}
