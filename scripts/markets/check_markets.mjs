/**
 * Markets publication check — FAIL CLOSED, independent of the build.
 *
 * Trust anchor: lanova/markets/publication-policy.json, a reviewed policy that pins the exact SHA-256 of every input,
 * configuration, generator and output, and lists the sources approved for publication. The registry, the data and the
 * manifest can be edited together; none of them can authorise anything by itself:
 *   1. every file pinned by the policy has its pinned hash; any other file under lanova/markets/data/ is refused;
 *   2. a data point's source must be approved by the POLICY (registry "verified" alone is not enough) and the registry
 *      entry of that source must be the one the policy pins (status manipulation changes its hash);
 *   3. every non-null data point is re-verified from its evidence: the document hash, then the record it points to
 *      (club facts and identities are read back from the source file; every league table is recomputed from the
 *      listed results; every Wikipedia-sourced result must have a confirmed revision cell);
 *   4. who may change the policy is NOT decided here: scripts/markets/publication_approval.mjs requires an independent
 *      GitHub review for any pull request that changes the policy or a pinned file.
 * What this cannot do: if the policy itself is changed, the check follows the new policy. The policy is protected only
 * by publication_approval.mjs, CODEOWNERS and branch protection — see lanova/markets/PUBLICATION-AND-ACCESS.md.
 * Usage (repo root): node scripts/markets/check_markets.mjs
 */
import {readFileSync, readdirSync, lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {checkRegistry, validateDatapoint} from '../../lanova/markets/schema.js';
import {loadDictionary} from '../../lanova/markets/financial-schema.js';
import {computeTable} from '../../lanova/markets/standings.js';
import {verifySources, RECORD as WP_RECORD} from './verify_wikipedia_sources.mjs';
import {seasonTables, OUT as ST_OUT} from './wikipedia_season_tables.mjs';
import {seasonResults, OUT as SR_OUT} from './wikipedia_season_results.mjs';

export const POLICY = 'lanova/markets/publication-policy.json';
const DATA = 'lanova/markets/data';
const sha = b => createHash('sha256').update(b).digest('hex');
const canon = o => JSON.stringify(o);   // registry entries are compared as parsed JSON, re-serialised

const readPlain = p => { if (lstatSync(p).isSymbolicLink()) throw new Error('symbolic link refused'); return readFileSync(p); };
export function checkMarkets({read = readPlain, list = null} = {}) {
  const problems = [], txt = p => read(p).toString('utf8'), P = p => JSON.parse(txt(p));
  let policy;
  try { policy = P(POLICY); } catch (e) { return {problems: [`publication policy unreadable: ${e.message}`]}; }
  if (policy.schema !== 'lanova-markets-publication-policy-v1' || policy.defaultDecision !== 'DENY' || typeof policy.artifacts !== 'object' || !Array.isArray(policy.approvedSources)) return {problems: ['publication policy: invalid structure (must be deny-by-default with pinned artifacts and approved sources)']};
  // 1. pinned artifacts
  for (const [path, h] of Object.entries(policy.artifacts)) {
    let b; try { b = read(path); } catch { problems.push(`${path}: pinned by the policy but missing`); continue; }
    if (sha(b) !== h) problems.push(`${path}: SHA-256 differs from the policy (changed without approval)`);
  }
  const files = list ?? (() => { const out = []; const walk = d => { for (const f of readdirSync(d)) { const p = `${d}/${f}`, st = lstatSync(p); if (st.isSymbolicLink()) problems.push(`${p}: symbolic link refused`); else if (st.isDirectory()) walk(p); else out.push(p); } }; walk(DATA); return out; })();
  for (const f of files) if (!(f in policy.artifacts)) problems.push(`${f}: not approved by the publication policy — refused`);
  if (problems.length) return {problems};   // nothing below is trustworthy if the files are not the approved ones
  // 2. sources: approved by the policy, registry entry as pinned
  const reg = P(`${DATA}/source-registry.json`); let sources;
  try { sources = checkRegistry(reg); } catch (e) { return {problems: [e.message]}; }
  for (const id of policy.approvedSources) { const s = sources.get(id); if (!s || s.rights.status !== 'verified') problems.push(`policy approves ${id}, but the registry does not hold it as verified`); else if (sha(canon(s)) !== policy.registryEntries?.[id]) problems.push(`registry entry ${id} differs from the reviewed entry`); }
  const fin = {dictionary: loadDictionary(P(`${DATA}/financial-metrics.json`))};
  // 3. data points, with evidence re-verified
  const input = P(`${DATA}/inputs/ofb-results-2012-2027.cc-by-sa.json`), wpev = P(`${DATA}/inputs/wikipedia-results-evidence.json`);
  const ix = Object.fromEntries(input.columns.map((c, i) => [c, i])), rowsById = new Map(input.matches.map(m => [m[ix.matchId], m]));
  const wdocs = new Set(wpev.documents.filter(d => Number.isInteger(d.revid) && /^[0-9a-f]{64}$/.test(d.wikitextSha256) && /^[0-9a-f]{40}$/.test(d.mediawikiSha1) && d.url === `https://${d.lang}.wikipedia.org/w/index.php?oldid=${d.revid}`).map(d => d.id));
  // Wikipedia sources: the committed revision bytes are re-hashed and every Wikipedia-sourced record is reconciled
  // against its matrix cell by an independent parser; the result must equal the committed verification record.
  let ws; try { ws = verifySources(read); } catch (e) { ws = {problems: [`source verification failed: ${e.message}`], text: null}; }
  for (const p of ws.problems) problems.push(`Wikipedia source verification: ${p}`);
  if (ws.text !== null && txt(WP_RECORD) !== ws.text) problems.push(`${WP_RECORD}: does not reproduce from the committed revisions`);
  let st; try { st = seasonTables(read); } catch (e) { st = null; problems.push(`season tables: ${e.message}`); }
  if (st && txt(ST_OUT) !== st.text) problems.push(`${ST_OUT}: does not reproduce from the committed revisions`);
  const seasonPages = st?.out.pages ?? [];
  // seasons absent from the release: re-extracted from the committed revision bytes, must equal the committed file
  let sr; try { sr = seasonResults(read); } catch (e) { sr = null; problems.push(`season results: ${e.message}`); }
  if (sr && txt(SR_OUT) !== sr.text) problems.push(`${SR_OUT}: does not reproduce from the committed revisions`);
  const gapPages = (sr?.out.pages ?? []).filter(p => p.usable);
  const verifiedRows = new Set((ws.record?.rows ?? []).filter(r => r.confirmed && r.evidenceAgrees).map(r => r.matchId));
  const confirmed = new Set(wpev.rows.filter(r => verifiedRows.has(r.matchId)).filter(r => {
    const m = rowsById.get(r.matchId);
    const ok = r.agrees && m && wdocs.has(r.document) && /^match_[A-Z0-9]+_[A-Z0-9]+$/.test(r.locator ?? '') && JSON.stringify(r.scoreInRevision) === JSON.stringify([m[ix.homeGoals], m[ix.awayGoals]]) && JSON.stringify(r.scoreInRecord) === JSON.stringify(r.scoreInRevision);
    if (r.agrees && !ok) problems.push(`Wikipedia evidence for match ${r.matchId} is inconsistent (document, cell or score)`);
    return ok;
  }).map(r => r.matchId)), docSha = new Map();
  for (const r of input.matches) if (r[ix.resultOrigin] === 'wikipedia' && !wpev.rows.some(x => x.matchId === r[ix.matchId])) problems.push(`match ${r[ix.matchId]}: Wikipedia-sourced result without revision evidence`);
  const fileSha = p => { if (!docSha.has(p)) { try { docSha.set(p, sha(read(p))); } catch { docSha.set(p, null); } } return docSha.get(p); };
  const at = (o, keys) => keys.reduce((x, k) => (x == null ? undefined : x[k]), o);
  let count = 0, withValue = 0;
  const WDATA = `${DATA}/inputs/wikidata-clubs.cc0.json`, wdEntities = P(WDATA).entities;
  const INPUT = `${DATA}/inputs/ofb-results-2012-2027.cc-by-sa.json`, ES_CLUBS = 'lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json';
  // kind: 'record' (a value read from a source record) or 'table' (a league table, recomputed below). Any value whose
  // evidence is not of a kind this checker can re-verify is refused (fail closed).
  const verify = (dp, where, kind = 'record') => {
    count++; for (const p of validateDatapoint(dp, sources, fin)) problems.push(`${where}: ${p}`);
    if (dp.value === null) return; withValue++;
    if (!policy.approvedSources.includes(dp.source?.id)) problems.push(`${where}: source ${dp.source?.id} is not approved by the publication policy`);
    const ev = dp.evidence ?? {}, doc = ev.document ?? {};
    if (doc.id === 'ofb:data-1.24.6:club') { if (doc.sha256 !== input.source.files.club.sha256 || doc.archiveSha256 !== input.source.archiveSha256) problems.push(`${where}: release document hash differs from the pinned input`); }
    else if (!doc.path || !(doc.path in policy.artifacts) || fileSha(doc.path) !== doc.sha256) problems.push(`${where}: evidence document ${doc.path ?? doc.url} is not a pinned file with the recorded SHA-256`);
    if (ev.supporting && (!(ev.supporting.path in policy.artifacts) || fileSha(ev.supporting.path) !== ev.supporting.sha256)) problems.push(`${where}: supporting evidence ${ev.supporting.path} is not a pinned file with the recorded SHA-256`);
    if (dp.domain === 'financial') { problems.push(`${where}: no reviewed verifier exists yet for financial values — refused until one is approved`); return; }
    if (kind === 'table') return;
    if (ev.crossCheck) {   // a VERIFIED identity must be confirmed by the pinned Wikidata extract: football club, competition country, same page
      const e = wdEntities[dp.value], title = ev.locator?.wikipedia_title, fold = x => (x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const ok = !!e && e.instanceOf.some(x => ['Q476028', 'Q103229495'].includes(x)) && (e.enwiki === title || fold(e.enwiki) === fold(title));
      if (ev.crossCheck.document?.path !== WDATA || fileSha(WDATA) !== ev.crossCheck.document?.sha256) problems.push(`${where}: Wikidata cross-check document is not the pinned extract`);
      if (dp.quality === 'VERIFIED' && !ok) problems.push(`${where}: identity marked VERIFIED but Wikidata does not confirm it`);
    }
    if (ev.via) { if (ev.via.path !== INPUT || doc.id !== 'ofb:data-1.24.6:club' || at(input, ev.via.key) !== dp.value) problems.push(`${where}: value differs from the source record ${(ev.via.key ?? []).join('.')}`); }
    else if (doc.id === 'lanova:spain-data:clubs-2026-27' && doc.path === ES_CLUBS) { const c = P(doc.path).clubs.find(x => x.id === ev.locator?.clubs?.id); if (!c || ev.locator.field !== 'wikidataQid' || c[ev.locator.field] !== dp.value) problems.push(`${where}: value not found at ${doc.path} ${ev.locator?.clubs?.id}.${ev.locator?.field}`); }
    else problems.push(`${where}: evidence of a kind this checker cannot re-verify — refused`);
  };
  const walk = (o, where) => { if (!o || typeof o !== 'object') return; if ('metric' in o && 'nature' in o) return verify(o, where); for (const [k, v] of Object.entries(o)) walk(v, `${where}/${k}`); };
  const clubs = P(`${DATA}/clubs.cc-by-sa.json`), standings = P(`${DATA}/standings.cc-by-sa.json`), financials = P(`${DATA}/financials.json`), comps = P(`${DATA}/competitions.json`).competitions;
  walk(clubs, 'clubs'); walk(financials, 'financials');
  const idOf = new Map(clubs.clubs.flatMap(c => c.aliases.map(a => [a, c.id])));
  for (const t of standings.tables) {
    const where = `standings ${t.competition} ${t.season}`; verify(t.provenance, where, 'table');
    if (t.status === 'unavailable') { if (t.rows.length) problems.push(`${where}: unavailable table with rows`); continue; }
    const comp = comps.find(c => c.id === t.competition), loc = t.provenance.evidence?.locator ?? {}, rule = comp.rule;
    if (!rule) { problems.push(`${where}: competition without a ranking rule`); continue; }
    let fixtures, teams;
    if (t.provenance.evidence?.document?.id === 'lanova:spain-data:results-laliga-2026-27' && t.provenance.evidence.document.path === 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json' && t.competition === 'es-laliga' && t.season === '2026/27') {
      const res = P(t.provenance.evidence.document.path), ok = new Set(loc.ids);
      fixtures = res.matches.map(m => ({h: m.home, a: m.away, hg: ok.has(m.id) && m.status === 'completed' ? m.score[0] : null, ag: ok.has(m.id) && m.status === 'completed' ? m.score[1] : null}));
      teams = [...new Set(res.matches.flatMap(m => [m.home, m.away]))].sort();
    } else if (t.provenance.evidence?.document?.path === SR_OUT) {
      const gp = gapPages.find(p => p.competition === t.competition && p.season === t.season), ids = new Set(loc.matchIds ?? []);
      if (!gp || loc.page !== gp.document || t.provenance.evidence.supporting?.path !== gp.file || t.provenance.evidence.supporting?.sha256 !== gp.sha256 || fileSha(gp.file) !== gp.sha256) { problems.push(`${where}: results matrix evidence is not a usable, committed season revision`); continue; }
      if (input.matches.some(m => m[ix.competition] === t.competition && m[ix.season] === t.season)) { problems.push(`${where}: a release season may not be replaced by a Wikipedia matrix`); continue; }
      if (ids.size !== gp.matches.length || gp.matches.some(m => !ids.has(m.matchId))) { problems.push(`${where}: evidence does not list exactly the results of the matrix`); continue; }
      teams = [...new Set(gp.clubs.map(c => c.club))].sort(); fixtures = gp.matches.map(m => ({h: m.home, a: m.away, hg: m.homeGoals, ag: m.awayGoals}));
      const two = gp.crossCheck && gp.crossCheck.agree === gp.matches.length && !gp.crossCheck.differ.length && !gp.crossCheck.unmatched, ss = t.provenance.evidence.secondSource;
      if (t.provenance.quality === 'VERIFIED' && !two) problems.push(`${where}: marked VERIFIED without full agreement of the second source`);
      if (ss && (!two || ss.path !== gp.crossCheck.file || ss.sha256 !== gp.crossCheck.sha256 || fileSha(ss.path) !== ss.sha256 || !(ss.path in policy.artifacts))) problems.push(`${where}: second-source evidence is not the pinned, agreeing openfootball file`);
    } else {
      if (t.provenance.evidence?.document?.path !== INPUT) { problems.push(`${where}: table evidence is not the pinned results input`); continue; }
      const ids = loc.matchIds ?? [], ms = ids.map(id => rowsById.get(id));
      if (ms.some(m => !m || m[ix.competition] !== t.competition || m[ix.season] !== t.season)) { problems.push(`${where}: evidence lists match ids that are not results of this table`); continue; }
      for (const m of ms) if (m[ix.resultOrigin] === 'wikipedia' && !confirmed.has(m[ix.matchId])) problems.push(`${where}: match ${m[ix.matchId]} used although its Wikipedia provenance is not confirmed`);
      const all = input.matches.filter(m => m[ix.competition] === t.competition && m[ix.season] === t.season);
      teams = [...new Set(all.flatMap(m => [m[ix.home], m[ix.away]]))].sort(); fixtures = ms.map(m => ({h: m[ix.home], a: m[ix.away], hg: m[ix.homeGoals], ag: m[ix.awayGoals]}));
    }
    // Points adjustments: only those of a usable season page, re-extracted from the committed revision bytes.
    const adj = t.provenance.evidence?.adjustments, page = seasonPages.find(x => x.competition === t.competition && x.season === t.season);
    let adjust = {};
    if (adj) {
      if (!comp.adjustments || !page?.usable || adj.page !== page.document || JSON.stringify(adj.items) !== JSON.stringify(page.adjustments.map(a => ({club: a.club, points: a.points, locator: a.locator})))) problems.push(`${where}: points adjustments do not match the verified season revision`);
      else adjust = Object.fromEntries(adj.items.map(a => [a.club, a.points]));
    } else if (comp.adjustments && page?.usable) problems.push(`${where}: a usable season revision exists but its adjustments were not applied`);
    if (!comp.adjustments && t.rows.some(r => r.pointsAdjustment)) problems.push(`${where}: adjustment in a competition that takes none`);
    const re = computeTable(rule, teams, fixtures, adjust, {season: t.season}).rows.map(r => [idOf.get(r.team) ?? (clubs.clubs.some(c => c.id === r.team) ? r.team : null), r.position, r.played, r.points, r.gf, r.ga]);
    const pub = t.rows.map(r => [r.club, r.position, r.played, r.points, r.goalsFor, r.goalsAgainst]);
    if (JSON.stringify(re) !== JSON.stringify(pub)) problems.push(`${where}: the published table does not match a recomputation from its evidence`);
    const played = fixtures.filter(f => f.hg !== null).length;
    if (t.matchesPlayed !== played || t.provenance.value !== `${played} results`) problems.push(`${where}: matchesPlayed differs from the evidence`);
  }
  for (const c of financials.clubs) for (const m of Object.values(c.metrics)) if (m.value !== null && m.nature !== 'REPORTED' && m.nature !== 'DERIVED') problems.push(`financials ${c.club}.${m.metric}: only REPORTED (or DERIVED from reported) values may be published`);
  for (const it of P(`${DATA}/feed.json`).items) if (!policy.approvedSources.includes(it.source?.id)) problems.push(`feed item ${it.id}: source not approved by the publication policy`);
  return {datapoints: count, withValue, problems, wikipedia: ws.record?.summary ?? null};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = checkMarkets();
  if (r.problems.length) { console.error(`FAIL markets check: ${r.problems.length} problem(s)\n` + r.problems.slice(0, 25).join('\n')); process.exit(1); }
  console.log(`PASS markets check: every file has its approved hash; ${r.datapoints} data points validated, ${r.withValue} with a value — each re-verified from its evidence (documents, records, recomputed tables); Wikipedia sources: ${r.wikipedia.confirmed}/${r.wikipedia.records} records confirmed from the committed revision bytes`);
}
