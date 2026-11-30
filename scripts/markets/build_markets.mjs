/**
 * LANOVA Market Intelligence V1 — deterministic build of the published Markets data (no network, no clock).
 *
 * Inputs (all committed, all from rights-verified sources — see lanova/markets/data/source-registry.json):
 *   lanova/markets/data/inputs/ofb-results-2012-2027.cc-by-sa.json  (OpenFootballBase data-1.24.6, extracted by extract_ofb_matches.py)
 *   lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json + results-laliga-2026-27.cc-by-sa.json  (LANOVA Spain data, PR #30)
 *   lanova/markets/data/competitions.json, lanova/markets/data/source-registry.json
 * Outputs (lanova/markets/data/): clubs, standings, financials, feed, coverage and a manifest of SHA-256 hashes.
 * Every data point is validated by lanova/markets/schema.js (fail closed); the build stops on any problem.
 * Usage (repo root): node scripts/markets/build_markets.mjs [--check]
 */
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {checkRegistry, validateDatapoint, unavailable, DATAPOINT_SCHEMA} from '../../lanova/markets/schema.js';
import {computeTable, RULES} from '../../lanova/markets/standings.js';

const D = 'lanova/markets/data', READ = '2026-11-30';
const J = f => JSON.parse(readFileSync(f, 'utf8'));
const reg = J(`${D}/source-registry.json`), sources = checkRegistry(reg), comps = J(`${D}/competitions.json`).competitions;
const ofb = J(`${D}/inputs/ofb-results-2012-2027.cc-by-sa.json`), esClubs = J('lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json'), esRes = J('lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json');
const problems = [], check = (dp, where) => { for (const p of validateDatapoint(dp, sources)) problems.push(`${where}: ${p}`); return dp; };
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\b(f\.?c|a\.?f\.?c|c\.?f)\b\.?/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SEASONS = [...new Set(ofb.matches.map(m => m[1]))].sort(), CURRENT = '2026/27';
const OFB_REF = `${ofb.source.release} (${ofb.source.releaseCommit.slice(0, 7)}), match table ${ofb.source.files.match.path}`;
const prov = (sourceId, ref, period, extra = {}) => ({source: {id: sourceId, ref}, period, updated: {read: READ, source: extra.sourceDate ?? null}, rights: {status: sources.get(sourceId).rights.status, licence: sources.get(sourceId).licence}});

// ---------------------------------------------------------------- club directory (2026/27 members of the three leagues)
const byQid = new Map(Object.values(ofb.clubs).filter(c => c.wikidataQid).map(c => [c.wikidataQid, c]));
const titleToId = new Map(), clubs = [];
const fact = (metric, value, c, unit = null) => (value === null || value === undefined
  ? unavailable({metric, unit, period: {label: 'as listed in the source'}, reason: 'not given by the source', read: READ})
  : check({metric, value, unit, nature: 'REPORTED', quality: 'UNVERIFIED', ...prov('ofb-data-1.24.6', `club table ${ofb.source.files.club.path}, Wikipedia infobox of "${c.wikipediaTitle}"`, {label: 'as listed in the source (current infobox)'})}, `${c.wikipediaTitle}.${metric}`));
for (const comp of comps) {
  if (comp.country === 'ES') {
    for (const c of esClubs.clubs.filter(x => x.competition === (comp.id === 'es-laliga' ? 'laliga' : 'segunda'))) {
      const o = byQid.get(c.wikidataQid);
      if (o) titleToId.set(o.wikipediaTitle, c.id);
      clubs.push({id: c.id, name: c.name, officialName: c.officialName ?? null, wikidataQid: c.wikidataQid, competition: comp.id, country: 'ES', aliases: [...new Set([c.name, ...(c.aliases ?? []), ...(o ? [o.wikipediaTitle] : [])])].sort(),
        identity: check({metric: 'identity', value: c.wikidataQid, nature: 'OBSERVED', quality: 'VERIFIED', ...prov('lanova-spain-data-v1', `lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json → ${c.id} (${(c.verification ?? []).length} sources)`, {label: '2026/27'})}, `${c.id}.identity`),
        facts: o ? {city: fact('city', o.city, o), stadium: fact('stadium', o.stadium, o), stadiumCapacity: fact('stadiumCapacity', o.stadiumCapacity, o, 'seats'), founded: fact('founded', o.founded, o)} : null});
    }
  } else {
    const titles = [...new Set(ofb.matches.filter(m => m[0] === comp.id && m[1] === CURRENT).flatMap(m => [m[4], m[5]]))].sort();
    for (const t of titles) {
      const o = ofb.clubs[t], id = `en-${slug(o.name ?? t)}`; titleToId.set(t, id);
      clubs.push({id, name: (o.name ?? t).replace(/\s+F\.C\.$/, ''), officialName: null, wikidataQid: o.wikidataQid, competition: comp.id, country: 'GB-ENG', aliases: [t],
        identity: check({metric: 'identity', value: o.wikidataQid, nature: 'OBSERVED', quality: 'SINGLE_SOURCE', ...prov('ofb-data-1.24.6', `${ofb.source.files.club.path}: Wikipedia title "${t}" → Wikidata ${o.wikidataQid}; 2026/27 ENG-PL fixtures`, {label: '2026/27'})}, `${id}.identity`),
        facts: {city: fact('city', o.city, o), stadium: fact('stadium', o.stadium, o), stadiumCapacity: fact('stadiumCapacity', o.stadiumCapacity, o, 'seats'), founded: fact('founded', o.founded, o)}});
    }
  }
}
if (new Set(clubs.map(c => c.id)).size !== clubs.length) problems.push('duplicate club id');
for (const comp of comps) if (clubs.filter(c => c.competition === comp.id).length !== comp.clubs) problems.push(`${comp.id}: ${clubs.filter(c => c.competition === comp.id).length} clubs, expected ${comp.clubs}`);

// ---------------------------------------------------------------- standings
const tables = [];
for (const comp of comps) for (const season of SEASONS) {
  const rule = comp.country === 'ES' ? 'rfef' : 'points-gd-gf';
  let fixtures, teams, origin, ref, sourceId, extraNote = null;
  if (comp.id === 'es-laliga' && season === CURRENT) {   // the approved, corrected LANOVA dataset (official corrections, suspended match)
    fixtures = esRes.matches.map(m => ({h: m.home, a: m.away, hg: m.status === 'completed' ? m.score[0] : null, ag: m.status === 'completed' ? m.score[1] : null}));
    teams = [...new Set(esRes.matches.flatMap(m => [m.home, m.away]))].sort(); sourceId = 'lanova-spain-data-v1'; ref = 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json';
    origin = {lanova: fixtures.filter(f => f.hg !== null).length}; extraNote = `${esRes.completeness.suspended.length} suspended fixture(s) not counted`;
  } else {
    const ms = ofb.matches.filter(m => m[0] === comp.id && m[1] === season);
    if (!ms.length) { tables.push({competition: comp.id, season, status: 'unavailable', rows: [], provenance: unavailable({metric: 'league table', period: {label: season}, reason: season === CURRENT ? 'no 2026/27 results in any rights-verified source' : 'season not in the source release', pendingSources: [], read: READ})}); continue; }
    teams = [...new Set(ms.flatMap(m => [m[4], m[5]]))].sort(); fixtures = ms.map(m => ({h: m[4], a: m[5], hg: m[6], ag: m[7]}));
    origin = {openfootball: ms.filter(m => m[8] === 'openfootball').length, wikipedia: ms.filter(m => m[8] === 'wikipedia').length}; sourceId = 'ofb-data-1.24.6'; ref = OFB_REF;
  }
  const played = fixtures.filter(f => f.hg !== null).length, lastDate = season === CURRENT && comp.id === 'es-laliga' ? esRes.matches.filter(m => m.status === 'completed').map(m => m.date).sort().at(-1) : (ofb.matches.filter(m => m[0] === comp.id && m[1] === season && m[6] !== null).map(m => m[2]).sort().at(-1) ?? null);
  const excluded = ofb.problems.filter(p => p.startsWith(`${comp.ofbCode} ${season}`)).length;
  const status = season === CURRENT ? 'in-progress' : played === comp.matchesPerSeason && teams.length === comp.clubs ? 'complete' : 'incomplete-source';
  const t = computeTable(rule, teams, fixtures);
  const singleSource = (origin.wikipedia ?? 0) > 0 || season === CURRENT;
  const provenance = check({metric: 'league table', value: `${played} results`, nature: 'DERIVED', quality: status === 'complete' && !singleSource ? 'SINGLE_SOURCE' : status === 'complete' ? 'SINGLE_SOURCE' : 'UNVERIFIED',
    method: `${RULES[rule]}; computed by LANOVA from match results; sanctions and points deductions are not in the source`, ...prov(sourceId, ref, {label: season, end: lastDate}, {sourceDate: lastDate})}, `${comp.id} ${season}`);
  tables.push({competition: comp.id, season, status, rule, matchesExpected: comp.matchesPerSeason, matchesPlayed: played, matchesExcluded: excluded, clubsInSource: teams.length, lastResult: lastDate, origin,
    licence: (origin.wikipedia ?? 0) > 0 || sourceId === 'lanova-spain-data-v1' ? 'CC BY-SA 4.0' : 'CC0 1.0', note: [status === 'incomplete-source' ? `the source has ${played} of ${comp.matchesPerSeason} results${excluded ? ` (${excluded} excluded: club not identified)` : ''}: not a final table` : null, status === 'in-progress' ? `in progress: results up to ${lastDate}` : null, extraNote].filter(Boolean).join('; ') || null,
    provenance, unresolved: t.unresolved.map(u => ({clubs: u.teams.map(x => titleToId.get(x) ?? x), positions: u.positions})),
    rows: t.rows.map(r => { const id = titleToId.get(r.team) ?? (clubs.some(c => c.id === r.team) ? r.team : null); return {club: id, name: clubs.find(c => c.id === id)?.name ?? ofb.clubs[r.team]?.name ?? r.team, position: r.position, sharedPositions: r.sharedPositions,
      played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, goalsFor: r.gf, goalsAgainst: r.ga, goalDifference: r.gd, points: r.points}; })});
}

// ---------------------------------------------------------------- financial profiles: nothing published until a source is rights-verified
const METRICS = [['revenue', 'Revenue (turnover)'], ['staffCosts', 'Staff costs (wages and salaries)'], ['staffCostRatio', 'Staff costs / revenue'], ['operatingResult', 'Operating result'], ['netResult', 'Net result'], ['netDebt', 'Net debt'], ['equity', 'Equity']];
const pending = c => (c.country === 'ES' ? ['es-club-annual-accounts', 'laliga-economic-reports'] : ['companies-house-uk']);
const financials = clubs.map(c => ({club: c.id, reportingCurrency: comps.find(x => x.id === c.competition).defaultCurrency,
  metrics: Object.fromEntries(METRICS.map(([m, label]) => [m, check({...unavailable({metric: m, unit: m === 'staffCostRatio' ? 'ratio' : 'money', currency: m === 'staffCostRatio' ? null : comps.find(x => x.id === c.competition).defaultCurrency,
    period: {label: 'latest published fiscal year (not imported)'}, reason: 'no rights-verified source of club accounts has been imported yet', pendingSources: pending(c), read: READ}), label}, `${c.id}.${m}`)]))}));

// ---------------------------------------------------------------- economic news and transactions feed: structure only
const feed = {schema: 'lanova-market-feed-v1', updated: READ, items: [],
  status: 'No item yet: no news or transaction source with verified publication rights. LANOVA does not scrape news sites or transfer databases.',
  itemSchema: {id: 'stable id', type: 'financial-report | transaction | regulatory | ownership | news', date: 'ISO date of the event', published: 'ISO date of the source', clubs: ['club ids'],
    headline: 'written by LANOVA (no copied text)', summary: 'written by LANOVA', figures: ['lanova-market-datapoint-v1 objects (validated)'], source: {id: 'registry id (rights verified)', url: 'link to the original', ref: 'page, document'}, nature: 'REPORTED | OBSERVED | ESTIMATED'},
  admission: ['the source is in the registry with rights.status "verified" and permitted use "public-display"', 'headline and summary are written by LANOVA; quotations stay within the source licence', 'every figure is a validated data point (currency, period, accounting basis)', 'transfer fees are shown only as REPORTED by a party to the transaction or ESTIMATED with the estimator named — never as fact']};

// ---------------------------------------------------------------- coverage (overview dashboard)
const coverage = {schema: 'lanova-market-coverage-v1', updated: READ, competitions: comps.map(comp => {
  const ts = tables.filter(t => t.competition === comp.id), cur = ts.find(t => t.season === CURRENT);
  return {competition: comp.id, name: comp.name, clubs: clubs.filter(c => c.competition === comp.id).length, seasons: ts.length, completeSeasons: ts.filter(t => t.status === 'complete').length,
    incompleteSeasons: ts.filter(t => t.status === 'incomplete-source').map(t => t.season), unavailableSeasons: ts.filter(t => t.status === 'unavailable').map(t => t.season),
    current: {season: CURRENT, status: cur?.status ?? 'unavailable', matchesPlayed: cur?.matchesPlayed ?? 0, matchesExpected: comp.matchesPerSeason, lastResult: cur?.lastResult ?? null},
    financialCoverage: {clubsWithReportedFigures: 0, clubs: clubs.filter(c => c.competition === comp.id).length, pendingSources: [...new Set(clubs.filter(c => c.competition === comp.id).flatMap(pending))]}};
}), sources: reg.sources.map(s => ({id: s.id, status: s.rights.status})), feedItems: 0};

if (problems.length) { console.error(`build refused — ${problems.length} problem(s):\n` + problems.slice(0, 30).join('\n')); process.exit(1); }
const ATTR = ['League results and club facts: OpenFootballBase-Data release data-1.24.6 — results from openfootball (CC0) and Wikipedia season pages (CC BY-SA 4.0); club facts from Wikipedia infoboxes (CC BY-SA 4.0). Identifiers: Wikidata (CC0).', 'LaLiga 2026/27 results and Spanish club registry: LANOVA Spain Real Football Data V1 (CC BY-SA 4.0).'];
const out = {
  'clubs.cc-by-sa.json': {schema: 'lanova-market-clubs-v1', datapointSchema: DATAPOINT_SCHEMA, licence: 'CC BY-SA 4.0', attribution: ATTR, modifiedByLanova: true, updated: READ, season: CURRENT, clubs},
  'standings.cc-by-sa.json': {schema: 'lanova-market-standings-v1', datapointSchema: DATAPOINT_SCHEMA, licence: 'CC BY-SA 4.0 (tables with Wikipedia-sourced or LANOVA results); CC0 1.0 otherwise — per table', attribution: ATTR, modifiedByLanova: true, updated: READ,
    caveat: 'Computed by LANOVA from match results. Sanctions and points deductions are not in the source; tables can differ from the official ones.', tables},
  'financials.json': {schema: 'lanova-market-financials-v1', datapointSchema: DATAPOINT_SCHEMA, updated: READ, status: 'No reported figure is published yet: no source of club accounts has verified publication rights. Every value is null with its reason.', clubs: financials},
  'feed.json': feed, 'coverage.json': coverage,
};
const files = Object.fromEntries(Object.entries(out).map(([f, d]) => [f, JSON.stringify(d, null, 1) + '\n']));
const sha = t => createHash('sha256').update(t).digest('hex');
files['manifest.json'] = JSON.stringify({schema: 'lanova-market-manifest-v1', updated: READ, builder: 'scripts/markets/build_markets.mjs',
  inputs: Object.fromEntries([`${D}/inputs/ofb-results-2012-2027.cc-by-sa.json`, `${D}/source-registry.json`, `${D}/competitions.json`, 'lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json', 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json'].map(f => [f, sha(readFileSync(f))])),
  outputs: Object.fromEntries(Object.entries(files).map(([f, t]) => [`${D}/${f}`, sha(t)]))}, null, 1) + '\n';
if (process.argv[2] === '--check') {
  const diff = Object.entries(files).filter(([f, t]) => !existsSync(`${D}/${f}`) || readFileSync(`${D}/${f}`, 'utf8') !== t).map(([f]) => f);
  console.log(diff.length ? `differs: ${diff.join(', ')}` : 'markets data reproduced exactly'); process.exit(diff.length ? 1 : 0);
}
for (const [f, t] of Object.entries(files)) writeFileSync(`${D}/${f}`, t);
console.log(`${clubs.length} clubs; ${tables.length} tables (${tables.filter(t => t.status === 'complete').length} complete, ${tables.filter(t => t.status === 'incomplete-source').length} incomplete, ${tables.filter(t => t.status === 'in-progress').length} in progress, ${tables.filter(t => t.status === 'unavailable').length} unavailable); financial values published: 0`);
