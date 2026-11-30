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
import {loadDictionary} from '../../lanova/markets/financial-schema.js';
import {computeTable, RULES} from '../../lanova/markets/standings.js';

const D = 'lanova/markets/data', READ = '2026-11-30';
const J = f => JSON.parse(readFileSync(f, 'utf8'));
const reg = J(`${D}/source-registry.json`), sources = checkRegistry(reg), comps = J(`${D}/competitions.json`).competitions;
const INPUT = `${D}/inputs/ofb-results-2012-2027.cc-by-sa.json`, WPEV = `${D}/inputs/wikipedia-results-evidence.json`, ES_CLUBS = 'lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json', ES_RES = 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json';
const DICT = loadDictionary(J(`${D}/financial-metrics.json`)), FIN = {dictionary: DICT};
const WD = `${D}/inputs/wikidata-clubs.cc0.json`, WST = `${D}/inputs/wikipedia-season-tables.json`, WSR = `${D}/inputs/wikipedia-season-results.json`, wd = J(WD).entities, wst = J(WST), wsr = J(WSR);
const ofbRaw = J(INPUT), wpev = J(WPEV), esClubs = J('lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json'), esRes = J('lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json');
const problems = [], check = (dp, where) => { for (const p of validateDatapoint(dp, sources, FIN)) problems.push(`${where}: ${p}`); return dp; };
const shaFile = f => createHash('sha256').update(readFileSync(f)).digest('hex');
// Rows as objects; a result taken from Wikipedia is used only if its revision cell confirms it (fail closed).
const ix = Object.fromEntries(ofbRaw.columns.map((c, i) => [c, i])), confirmed = new Set(wpev.rows.filter(r => r.agrees).map(r => r.matchId));
const allRows = ofbRaw.matches.map(m => Object.fromEntries(Object.entries(ix).map(([c, i]) => [c, m[i]])));
const unconfirmed = allRows.filter(r => r.resultOrigin === 'wikipedia' && !confirmed.has(r.matchId));
// A season absent from the release is filled only from a usable Wikipedia results matrix (every cell read, every club
// identified); a club the release never lists takes its identity from the pinned Wikidata extract.
const gapPages = wsr.pages.filter(p => p.usable && !allRows.some(r => r.competition === p.competition && r.season === p.season));
const gapClubs = Object.fromEntries(gapPages.flatMap(p => p.clubs).filter(c => !ofbRaw.clubs[c.club]).map(c => [c.club, {wikipediaTitle: c.club, name: wd[c.wikidataQid]?.labels.en ?? c.club, wikidataQid: c.wikidataQid, identityFrom: 'wikidata'}]));
const gapRows = gapPages.flatMap(p => p.matches.map(m => ({matchId: m.matchId, competition: p.competition, season: p.season, date: null, home: m.home, away: m.away, homeGoals: m.homeGoals, awayGoals: m.awayGoals, resultOrigin: 'wikipedia-matrix', locator: m.locator, document: p.document})));
const ofb = {...ofbRaw, clubs: {...ofbRaw.clubs, ...gapClubs}, rows: [...allRows.map(r => (r.resultOrigin === 'wikipedia' && !confirmed.has(r.matchId) ? {...r, homeGoals: null, awayGoals: null, resultOrigin: null, excluded: 'Wikipedia provenance not confirmed'} : r)), ...gapRows]};
const DOCS = {
  ofbClub: {id: 'ofb:data-1.24.6:club', url: ofbRaw.source.archive, path: `${ofbRaw.source.files.club.path} (in the release archive)`, sha256: ofbRaw.source.files.club.sha256, archiveSha256: ofbRaw.source.archiveSha256},
  input: {id: 'markets-input:ofb-results', path: INPUT, sha256: shaFile(INPUT), derivedFrom: {url: ofbRaw.source.archive, file: ofbRaw.source.files.match.path, sha256: ofbRaw.source.files.match.sha256}},
  esClubs: {id: 'lanova:spain-data:clubs-2026-27', path: ES_CLUBS, sha256: shaFile(ES_CLUBS)},
  esRes: {id: 'lanova:spain-data:results-laliga-2026-27', path: ES_RES, sha256: shaFile(ES_RES)},
  wikidata: {id: 'markets-input:wikidata-clubs', path: WD, sha256: shaFile(WD)},
  seasonTables: {id: 'markets-input:wikipedia-season-tables', path: WST, sha256: shaFile(WST)},
  seasonResults: {id: 'markets-input:wikipedia-season-results', path: WSR, sha256: shaFile(WSR)},
};
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\b(f\.?c|a\.?f\.?c|c\.?f)\b\.?/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const NATIVE = {IT: 'it', DE: 'de', 'GB-ENG': 'en'}, FOOTBALL_CLUB = new Set(['Q476028', 'Q103229495']);
const COUNTRY = {IT: {Q38: 'IT', Q172579: 'IT'}, DE: {Q183: 'DE'}, 'GB-ENG': {Q145: 'GB-ENG', Q21: 'GB-ENG', Q25: 'GB-WLS'}};
const norm = s => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Identity of a release club against Wikidata: football club, country of the competition, same Wikipedia page (or renamed page). */
function identityCheck(o, w, comp) {
  if (!w) return {verified: false, country: comp.country, note: `Wikidata ${o.wikidataQid} not retrieved: identity from the release only`};
  const country = w.country.map(c => COUNTRY[comp.country]?.[c]).find(Boolean) ?? null;
  const club = w.instanceOf.some(x => FOOTBALL_CLUB.has(x)), same = w.enwiki === o.wikipediaTitle || norm(w.enwiki) === norm(o.wikipediaTitle);
  if (club && country && same) return {verified: true, country, note: `Wikidata ${o.wikidataQid} is a football club in the competition's country and links the same Wikipedia page${w.enwiki === o.wikipediaTitle ? '' : ` (renamed "${w.enwiki}")`}`};
  return {verified: false, country: country ?? comp.country, note: `Wikidata ${o.wikidataQid}: ${[!club && 'not typed as a football club', !country && 'country differs', !same && `Wikipedia page now "${w.enwiki}" (refounded or renamed club)`].filter(Boolean).join('; ')}`};
}
const SEASONS = [...new Set(ofb.rows.map(r => r.season))].sort(), CURRENT = '2026/27';
const OFB_REF = `${ofb.source.release} (${ofb.source.releaseCommit.slice(0, 7)}), match table ${ofb.source.files.match.path}`;
const prov = (sourceId, ref, period, extra = {}) => ({source: {id: sourceId, ref}, period, updated: {read: READ, source: extra.sourceDate ?? null}, rights: {status: sources.get(sourceId).rights.status, licence: sources.get(sourceId).licence}});

// ---------------------------------------------------------------- club directory (2026/27 members of the three leagues)
const byQid = new Map(Object.values(ofb.clubs).filter(c => c.wikidataQid).map(c => [c.wikidataQid, c]));
const titleToId = new Map(), clubs = [];
const fact = (metric, value, c, unit = null) => (value === null || value === undefined
  ? unavailable({metric, unit, period: {label: 'as listed in the source'}, reason: 'not given by the source', read: READ})
  : check({metric, value, unit, nature: 'REPORTED', quality: 'UNVERIFIED', ...prov('ofb-data-1.24.6', `club table ${ofb.source.files.club.path}, Wikipedia infobox of "${c.wikipediaTitle}"`, {label: 'as listed in the source (current infobox)'}),
    evidence: {document: DOCS.ofbClub, locator: {table: 'club', wikipedia_title: c.wikipediaTitle, field: {city: 'city', stadium: 'stadium', stadiumCapacity: 'stadium_capacity', founded: 'founded'}[metric]}, via: {path: INPUT, key: ['clubs', c.wikipediaTitle, metric]}, transformation: 'copied as published (Wikipedia infobox read by the release); not verified'}}, `${c.wikipediaTitle}.${metric}`));
for (const comp of comps) {
  if (comp.country === 'ES') {
    for (const c of esClubs.clubs.filter(x => x.competition === (comp.id === 'es-laliga' ? 'laliga' : 'segunda'))) {
      const o = byQid.get(c.wikidataQid);
      if (o) titleToId.set(o.wikipediaTitle, c.id);
      clubs.push({id: c.id, name: c.name, officialName: c.officialName ?? null, wikidataQid: c.wikidataQid, competition: comp.id, country: 'ES', aliases: [...new Set([c.name, ...(c.aliases ?? []), ...(o ? [o.wikipediaTitle] : [])])].sort(),
        identity: check({metric: 'identity', value: c.wikidataQid, nature: 'OBSERVED', quality: 'VERIFIED', ...prov('lanova-spain-data-v1', `lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json → ${c.id} (${(c.verification ?? []).length} sources)`, {label: '2026/27'}),
          evidence: {document: DOCS.esClubs, locator: {clubs: {id: c.id}, field: 'wikidataQid'}, transformation: 'copied (identity verified in Spain Real Football Data V1)'}}, `${c.id}.identity`),
        facts: o ? {city: fact('city', o.city, o), stadium: fact('stadium', o.stadium, o), stadiumCapacity: fact('stadiumCapacity', o.stadiumCapacity, o, 'seats'), founded: fact('founded', o.founded, o)} : null});
    }
  } else if (!comp.idPrefix) {
    const titles = [...new Set(ofb.rows.filter(r => r.competition === comp.id && r.season === CURRENT).flatMap(r => [r.home, r.away]))].sort();
    for (const t of titles) {
      const o = ofb.clubs[t], id = `en-${slug(o.name ?? t)}`; titleToId.set(t, id);
      clubs.push({id, name: (o.name ?? t).replace(/\s+F\.C\.$/, ''), officialName: null, wikidataQid: o.wikidataQid, competition: comp.id, country: 'GB-ENG', aliases: [t],
        identity: check({metric: 'identity', value: o.wikidataQid, nature: 'OBSERVED', quality: 'SINGLE_SOURCE', ...prov('ofb-data-1.24.6', `${ofb.source.files.club.path}: Wikipedia title "${t}" → Wikidata ${o.wikidataQid}; 2026/27 ENG-PL fixtures`, {label: '2026/27'}),
          evidence: {document: DOCS.ofbClub, locator: {table: 'club', wikipedia_title: t, field: 'wikidata_qid'}, via: {path: INPUT, key: ['clubs', t, 'wikidataQid']}, transformation: 'copied (Wikidata identifier read by the release)'}}, `${id}.identity`),
        facts: {city: fact('city', o.city, o), stadium: fact('stadium', o.stadium, o), stadiumCapacity: fact('stadiumCapacity', o.stadiumCapacity, o, 'seats'), founded: fact('founded', o.founded, o)}});
    }
  } else {   // Serie A, Championship, Bundesliga: release identity (Wikipedia title → Wikidata), checked against Wikidata
    const titles = [...new Set(ofb.rows.filter(r => r.competition === comp.id && r.season === CURRENT).flatMap(r => [r.home, r.away]))].sort();
    for (const t of titles) {
      const o = ofb.clubs[t], id = `${comp.idPrefix}-${slug(o.name ?? t)}`, w = wd[o.wikidataQid] ?? null; titleToId.set(t, id);
      const ic = identityCheck(o, w, comp), official = w ? (w.officialNames.find(n => n.lang === NATIVE[comp.country]) ?? w.officialNames.find(n => n.lang === 'en') ?? w.officialNames[0] ?? null) : null;
      const aliases = [...new Set([t, o.name, ...(w ? [...Object.values(w.labels), ...Object.values(w.aliases).flat()] : [])].filter(Boolean))].sort();
      clubs.push({id, name: w?.labels.en ?? o.name ?? t, officialName: official?.text ?? null, officialNameSource: official ? `Wikidata ${o.wikidataQid} P1448 (${official.lang}), CC0` : 'no official name (P1448) in Wikidata',
        wikidataQid: o.wikidataQid, competition: comp.id, country: ic.country, aliases,
        identity: check({metric: 'identity', value: o.wikidataQid, nature: 'OBSERVED', quality: ic.verified ? 'VERIFIED' : 'SINGLE_SOURCE', ...prov('ofb-data-1.24.6', `${ofb.source.files.club.path}: Wikipedia title "${t}" → Wikidata ${o.wikidataQid}; ${CURRENT} ${comp.ofbCode} fixtures. ${ic.note}`, {label: CURRENT}),
          evidence: {document: DOCS.ofbClub, locator: {table: 'club', wikipedia_title: t, field: 'wikidata_qid'}, via: {path: INPUT, key: ['clubs', t, 'wikidataQid']}, transformation: 'copied (Wikidata identifier read by the release)',
            crossCheck: {document: DOCS.wikidata, locator: {entity: o.wikidataQid}, result: ic.note}}}, `${id}.identity`),
        facts: {city: fact('city', o.city, o), stadium: fact('stadium', o.stadium, o), stadiumCapacity: fact('stadiumCapacity', o.stadiumCapacity, o, 'seats'), founded: fact('founded', o.founded, o)},
        squad: unavailable({metric: 'squad', period: {label: CURRENT}, reason: 'no squad source with verified publication rights (player data: see Player Intelligence source rights)', read: READ})});
    }
  }
}
if (new Set(clubs.map(c => c.id)).size !== clubs.length) problems.push('duplicate club id');
for (const comp of comps) if (clubs.filter(c => c.competition === comp.id).length !== comp.clubs) problems.push(`${comp.id}: ${clubs.filter(c => c.competition === comp.id).length} clubs, expected ${comp.clubs}`);

// ---------------------------------------------------------------- standings
const tables = [];
for (const comp of comps) for (const season of SEASONS) {
  const rule = comp.rule;
  let fixtures, teams, origin, ref, sourceId, extraNote = null, evidence = null, gapVerified = false;
  if (comp.id === 'es-laliga' && season === CURRENT) {   // the approved, corrected LANOVA dataset (official corrections, suspended match)
    fixtures = esRes.matches.map(m => ({h: m.home, a: m.away, hg: m.status === 'completed' ? m.score[0] : null, ag: m.status === 'completed' ? m.score[1] : null}));
    teams = [...new Set(esRes.matches.flatMap(m => [m.home, m.away]))].sort(); sourceId = 'lanova-spain-data-v1'; ref = 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json';
    origin = {lanova: fixtures.filter(f => f.hg !== null).length}; extraNote = `${esRes.completeness.suspended.length} suspended fixture(s) not counted`;
    evidence = {document: DOCS.esRes, locator: {matches: {status: 'completed'}, ids: esRes.matches.filter(m => m.status === 'completed').map(m => m.id)}};
  } else {
    const ms = ofb.rows.filter(r => r.competition === comp.id && r.season === season);
    if (!ms.length) { tables.push({competition: comp.id, season, status: 'unavailable', rows: [], provenance: unavailable({metric: 'league table', period: {label: season}, reason: season === CURRENT ? 'no 2026/27 results in any rights-verified source' : 'season not in the source release', pendingSources: [], read: READ})}); continue; }
    teams = [...new Set(ms.flatMap(r => [r.home, r.away]))].sort(); fixtures = ms.map(r => ({h: r.home, a: r.away, hg: r.homeGoals, ag: r.awayGoals}));
    if (ms.every(r => r.resultOrigin === 'wikipedia-matrix')) {   // a season absent from the release, from its verified Wikipedia results matrix
      const gp = gapPages.find(p => p.competition === comp.id && p.season === season);
      origin = {wikipedia: ms.length}; sourceId = 'wikipedia-en-season-pages'; ref = `${gp.document}, results matrix (${gp.url})`;
      const both = gp.crossCheck && gp.crossCheck.agree === gp.matches.length;
      extraNote = `season absent from the OpenFootballBase release: results read cell by cell from ${gp.document}${both ? `; all ${gp.matches.length} equal in a second source (openfootball, CC0, cross-check only)` : ''}`;
      evidence = {document: DOCS.seasonResults, locator: {competition: comp.id, season, page: gp.document, matchIds: ms.map(r => r.matchId)}, supporting: {path: gp.file, sha256: gp.sha256},
        ...(both ? {secondSource: {path: gp.crossCheck.file, sha256: gp.crossCheck.sha256, url: gp.crossCheck.document, agree: gp.crossCheck.agree}} : {})};
      gapVerified = both;
    } else {
    origin = {openfootball: ms.filter(r => r.resultOrigin === 'openfootball').length, wikipedia: ms.filter(r => r.resultOrigin === 'wikipedia').length}; sourceId = 'ofb-data-1.24.6'; ref = OFB_REF;
    const excludedWp = ms.filter(r => r.excluded).length; if (excludedWp) extraNote = `${excludedWp} Wikipedia-sourced result(s) excluded: provenance not confirmed`;
    evidence = {document: DOCS.input, locator: {competition: comp.id, season, matchIds: ms.filter(r => r.homeGoals !== null).map(r => r.matchId)},
      ...(origin.wikipedia ? {supporting: {path: WPEV, sha256: shaFile(WPEV), documents: wpev.documents.map(d => ({id: d.id, url: d.url, wikitextSha256: d.wikitextSha256})), rows: origin.wikipedia}} : {})};
    }
  }
  const played = fixtures.filter(f => f.hg !== null).length, lastDate = season === CURRENT && comp.id === 'es-laliga' ? esRes.matches.filter(m => m.status === 'completed').map(m => m.date).sort().at(-1) : (ofb.rows.filter(r => r.competition === comp.id && r.season === season && r.homeGoals !== null).map(r => r.date).sort().at(-1) ?? null);
  const excluded = ofb.problems.filter(p => p.startsWith(`${comp.ofbCode} ${season}`) && /not identified/.test(p)).length, playOffs = ofb.problems.filter(p => p.startsWith(`${comp.ofbCode} ${season}`) && /play-off match/.test(p)).length;
  const status = season === CURRENT ? 'in-progress' : played === comp.matchesPerSeason && teams.length === comp.clubs ? 'complete' : 'incomplete-source';
  // Points adjustments: only for competitions that take them from verified season tables, and only from a usable page.
  const page = comp.adjustments ? wst.pages.find(x => x.competition === comp.id && x.season === season) : null;
  const adjust = page?.usable ? Object.fromEntries(page.adjustments.map(a => [a.club, a.points])) : {};
  const adjNote = !comp.adjustments ? null : !page ? 'points deductions not verified (season revision not retrieved): computed from results only'
    : !page.usable ? `points deductions not verified (${page.problems[0]}): computed from results only`
    : page.adjustments.length ? `points adjustments applied: ${page.adjustments.map(a => `${ofb.clubs[a.club]?.name ?? a.club} ${a.points > 0 ? '+' : ''}${a.points}`).join(', ')} (${page.document})` : `no points adjustment in ${page.document}`;
  const t = computeTable(rule, teams, fixtures, adjust, {season});
  const provenance = check({metric: 'league table', value: `${played} results`, nature: 'DERIVED', quality: status === 'complete' && gapVerified ? 'VERIFIED' : status === 'complete' ? 'SINGLE_SOURCE' : 'UNVERIFIED',
    method: `${RULES[rule]}; computed by LANOVA from match results; ${comp.adjustments ? (page?.usable ? 'points adjustments as published in the season revision' : 'points deductions not verified for this season') : 'sanctions and points deductions are not in the source'}`, ...prov(sourceId, ref, {label: season, end: lastDate}, {sourceDate: lastDate}),
    evidence: {...evidence, ...(page?.usable ? {adjustments: {document: DOCS.seasonTables, page: page.document, items: page.adjustments.map(a => ({club: a.club, points: a.points, locator: a.locator}))}} : {}),
      transformation: `league table: ${RULES[rule]} (lanova/markets/standings.js, rule "${rule}") over the listed results${page?.usable && page.adjustments.length ? ', with the listed points adjustments' : ''}`}}, `${comp.id} ${season}`);
  tables.push({competition: comp.id, season, status, rule, matchesExpected: comp.matchesPerSeason, matchesPlayed: played, matchesExcluded: excluded, clubsInSource: teams.length, lastResult: lastDate, origin,
    licence: (origin.wikipedia ?? 0) > 0 || sourceId === 'lanova-spain-data-v1' ? 'CC BY-SA 4.0' : 'CC0 1.0', note: [status === 'incomplete-source' ? `the source has ${played} of ${comp.matchesPerSeason} results${excluded ? ` (${excluded} excluded: club not identified)` : ''}: not a final table` : null, status === 'in-progress' ? `in progress: results up to ${lastDate}` : null, extraNote, playOffs ? `${playOffs} play-off match(es) excluded from the league table` : null, adjNote].filter(Boolean).join('; ') || null,
    provenance, unresolved: t.unresolved.map(u => ({clubs: u.teams.map(x => titleToId.get(x) ?? x), positions: u.positions})),
    rows: t.rows.map(r => { const id = titleToId.get(r.team) ?? (clubs.some(c => c.id === r.team) ? r.team : null); return {club: id, name: clubs.find(c => c.id === id)?.name ?? ofb.clubs[r.team]?.name ?? r.team, position: r.position, sharedPositions: r.sharedPositions,
      played: r.played, won: r.won, drawn: r.drawn, lost: r.lost, goalsFor: r.gf, goalsAgainst: r.ga, goalDifference: r.gd, points: r.points, ...(r.adjustment ? {pointsAdjustment: r.adjustment} : {})}; }),
    ...(comp.adjustments ? {crossCheck: crossCheck(page, t, status)} : {})});
}
/** Compares a computed final table with the table published in the season revision (order, W/D/L, goals). */
function crossCheck(page, t, status) {
  if (!page) return {status: 'not available', reason: 'season revision not retrieved'};
  if (status !== 'complete') return {status: 'not compared', reason: 'season not complete', document: page.document};
  if (!page.usable) return {status: 'not compared', reason: page.problems[0], document: page.document};
  const mine = new Map(t.rows.map(r => [r.team, r])), mismatches = [];
  for (const p of page.rows) {
    const r = mine.get(p.club);
    if (!r) { mismatches.push({club: p.club, field: 'club', published: p.link, computed: null}); continue; }
    for (const [f, a, b] of [['position', r.position, p.position], ['won', r.won, p.won], ['drawn', r.drawn, p.drawn], ['lost', r.lost, p.lost], ['goalsFor', r.gf, p.gf], ['goalsAgainst', r.ga, p.ga]])
      if (b !== null && a !== b && !(f === 'position' && r.sharedPositions && b >= r.sharedPositions[0] && b <= r.sharedPositions[1])) mismatches.push({club: p.club, field: f, published: b, computed: a});
  }
  return {status: mismatches.length ? 'differences' : 'agrees', document: page.document, rowsCompared: page.rows.length, rowsAgree: page.rows.filter(p => !mismatches.some(m => m.club === p.club)).length, mismatches};
}

// ---------------------------------------------------------------- financial profiles: nothing published until a source is rights-verified
const METRICS = ['revenue', 'staffCosts', 'staffCostRatio', 'operatingResult', 'netResult', 'netDebt', 'equity'].map(id => [id, DICT.get(id).label]);
const pending = c => (c.country === 'ES' ? ['es-club-annual-accounts', 'laliga-economic-reports'] : c.country === 'IT' ? ['it-club-annual-accounts'] : c.country === 'DE' ? ['de-unternehmensregister'] : ['companies-house-uk']);

// ---------------------------------------------------------------- promotions and relegations (new competitions): derived from season membership
// Entering / leaving a competition between two consecutive seasons that are both in the data. The direction is stated
// only when it follows from the covered leagues (a top division can only be left downwards and entered from below; an
// English club moving between the Premier League and the Championship is seen in both).
for (const comp of comps.filter(c => c.idPrefix)) for (let i = 1; i < SEASONS.length; i++) {
  const t = tables.find(x => x.competition === comp.id && x.season === SEASONS[i]); if (!t) continue;
  const prev = titlesOf(comp.id, SEASONS[i - 1]), cur = titlesOf(comp.id, SEASONS[i]);
  if (!prev || !cur) { t.movements = {status: 'not available', reason: `${!prev ? SEASONS[i - 1] : SEASONS[i]} not in the data`}; continue; }
  const other = comps.find(c => c.country === comp.country && c.id !== comp.id && c.tier < comp.tier) ?? null;   // the covered division above, if any
  const otherPrev = other ? titlesOf(other.id, SEASONS[i - 1]) : null, otherCur = other ? titlesOf(other.id, SEASONS[i]) : null;
  const label = x => ({club: titleToId.get(x) ?? null, name: ofb.clubs[x]?.name ?? x, wikidataQid: ofb.clubs[x]?.wikidataQid ?? null});
  const entered = [...cur].filter(x => !prev.has(x)).sort().map(x => ({...label(x), from: otherPrev?.has(x) ? `${other.id} (relegated)` : 'lower division, not covered (promoted)'}));
  const left = [...prev].filter(x => !cur.has(x)).sort().map(x => ({...label(x), to: otherCur?.has(x) ? `${other.id} (promoted)` : 'lower division, not covered (relegated)'}));
  t.movements = {status: 'derived', method: `clubs of ${SEASONS[i]} not in ${SEASONS[i - 1]} (entered) and the reverse (left), from the season results${other ? `; ${other.id} checked for the direction` : ''}`, entered, left};
}
function titlesOf(comp, season) { const ms = ofb.rows.filter(r => r.competition === comp && r.season === season); return ms.length ? new Set(ms.flatMap(r => [r.home, r.away])) : null; }

// ---------------------------------------------------------------- historical identities (new competitions): every club of 2012/13–2026/27 not in the directory
const inDirectory = new Set([...titleToId.keys()]);
const historical = [...new Set(ofb.rows.filter(r => comps.some(c => c.idPrefix && c.id === r.competition)).flatMap(r => [r.home, r.away]))].filter(x => !inDirectory.has(x)).sort().map(x => {
  const o = ofb.clubs[x], comp = comps.find(c => ofb.rows.some(r => r.competition === c.id && (r.home === x || r.away === x)) && c.idPrefix), ic = identityCheck(o, wd[o.wikidataQid] ?? null, comp);
  return {wikipediaTitle: x, name: wd[o.wikidataQid]?.labels.en ?? o.name ?? x, wikidataQid: o.wikidataQid, identityVerified: ic.verified, identityNote: ic.note,
    seasons: comps.filter(c => c.idPrefix).flatMap(c => SEASONS.filter(se => ofb.rows.some(r => r.competition === c.id && r.season === se && (r.home === x || r.away === x))).map(se => ({competition: c.id, season: se})))};
});
const financials = clubs.map(c => ({club: c.id, reportingCurrency: comps.find(x => x.id === c.competition).defaultCurrency,
  metrics: Object.fromEntries(METRICS.map(([m, label]) => [m, check({domain: 'financial', ...unavailable({metric: m, unit: DICT.get(m).unit, currency: DICT.get(m).unit === 'ratio' ? null : comps.find(x => x.id === c.competition).defaultCurrency,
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
    financialCoverage: {clubsWithReportedFigures: 0, clubs: clubs.filter(c => c.competition === comp.id).length, pendingSources: [...new Set(clubs.filter(c => c.competition === comp.id).flatMap(pending))]},
    ...(comp.idPrefix ? {identities: {verified: clubs.filter(c => c.competition === comp.id && c.identity.quality === 'VERIFIED').length, singleSource: clubs.filter(c => c.competition === comp.id && c.identity.quality !== 'VERIFIED').length},
      officialNames: clubs.filter(c => c.competition === comp.id && c.officialName).length, squads: {available: 0, reason: 'no squad source with verified publication rights'},
      pointsAdjustments: {seasonsVerified: ts.filter(t => t.provenance.evidence?.adjustments).map(t => t.season), seasonsNotVerified: ts.filter(t => t.status !== 'unavailable' && !t.provenance.evidence?.adjustments).map(t => t.season),
        applied: ts.flatMap(t => (t.provenance.evidence?.adjustments?.items ?? []).map(a => ({season: t.season, club: ofb.clubs[a.club]?.name ?? a.club, points: a.points})))},
      externalCheck: {complete: ts.filter(t => t.crossCheck?.status === 'agrees').length, withDifferences: ts.filter(t => t.crossCheck?.status === 'differences').map(t => t.season), notCompared: ts.filter(t => t.status === 'complete' && !['agrees', 'differences'].includes(t.crossCheck?.status)).map(t => t.season)}} : {})};
}), sources: reg.sources.map(s => ({id: s.id, status: s.rights.status})), feedItems: 0};

if (unconfirmed.length) console.warn(`${unconfirmed.length} Wikipedia-sourced result(s) excluded: provenance not confirmed`);
if (problems.length) { console.error(`build refused — ${problems.length} problem(s):\n` + problems.slice(0, 30).join('\n')); process.exit(1); }
const ATTR = ['League results and club facts: OpenFootballBase-Data release data-1.24.6 — results from openfootball (CC0) and Wikipedia season pages (CC BY-SA 4.0; the exact revisions, the attribution of their authors and the cell of every such result are in inputs/wikipedia-results-evidence.json); club facts from Wikipedia infoboxes (CC BY-SA 4.0). Identifiers: Wikidata (CC0).', 'LaLiga 2026/27 results and Spanish club registry: LANOVA Spain Real Football Data V1 (CC BY-SA 4.0).', 'Serie A, Championship and Bundesliga points adjustments and the external check of the computed tables: Wikipedia season pages, exact revisions and attribution in sources/wikipedia/retrievals.json (CC BY-SA 4.0). Official club names and aliases: Wikidata (CC0).'];
const out = {
  'clubs.cc-by-sa.json': {schema: 'lanova-market-clubs-v1', datapointSchema: DATAPOINT_SCHEMA, licence: 'CC BY-SA 4.0', attribution: ATTR, modifiedByLanova: true, updated: READ, season: CURRENT, clubs,
    historical: {note: 'Clubs of Serie A, the Championship and the Bundesliga in 2012/13–2026/27 that are not in a covered league in 2026/27 (identity only).', clubs: historical}},
  'standings.cc-by-sa.json': {schema: 'lanova-market-standings-v1', datapointSchema: DATAPOINT_SCHEMA, licence: 'CC BY-SA 4.0 (tables with Wikipedia-sourced or LANOVA results); CC0 1.0 otherwise — per table', attribution: ATTR, modifiedByLanova: true, updated: READ,
    caveat: 'Computed by LANOVA from match results. Premier League, LaLiga and LaLiga 2: sanctions and points deductions are not in the source. Serie A, Championship and Bundesliga: points adjustments applied only where the season revision was retrieved and verified (see each table). Tables can differ from the official ones.', tables},
  'financials.json': {schema: 'lanova-market-financials-v1', datapointSchema: DATAPOINT_SCHEMA, financialSchema: 'lanova/markets/financial-schema.js', metricsDictionary: 'lanova/markets/data/financial-metrics.json', documents: [], updated: READ, status: 'No reported figure is published yet: no source of club accounts has verified publication rights. Every value is null with its reason.', clubs: financials},
  'feed.json': feed, 'coverage.json': coverage,
};
const files = Object.fromEntries(Object.entries(out).map(([f, d]) => [f, JSON.stringify(d, null, 1) + '\n']));
const sha = t => createHash('sha256').update(t).digest('hex');
files['manifest.json'] = JSON.stringify({schema: 'lanova-market-manifest-v1', updated: READ, builder: 'scripts/markets/build_markets.mjs',
  inputs: Object.fromEntries([INPUT, WPEV, `${D}/financial-metrics.json`, `${D}/source-registry.json`, `${D}/competitions.json`, 'lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json', 'lanova/cases/spain-data/results-laliga-2026-27.cc-by-sa.json'].map(f => [f, sha(readFileSync(f))])),
  outputs: Object.fromEntries(Object.entries(files).map(([f, t]) => [`${D}/${f}`, sha(t)]))}, null, 1) + '\n';
if (process.argv[2] === '--check') {
  const diff = Object.entries(files).filter(([f, t]) => !existsSync(`${D}/${f}`) || readFileSync(`${D}/${f}`, 'utf8') !== t).map(([f]) => f);
  console.log(diff.length ? `differs: ${diff.join(', ')}` : 'markets data reproduced exactly'); process.exit(diff.length ? 1 : 0);
}
for (const [f, t] of Object.entries(files)) writeFileSync(`${D}/${f}`, t);
console.log(`${clubs.length} clubs; ${tables.length} tables (${tables.filter(t => t.status === 'complete').length} complete, ${tables.filter(t => t.status === 'incomplete-source').length} incomplete, ${tables.filter(t => t.status === 'in-progress').length} in progress, ${tables.filter(t => t.status === 'unavailable').length} unavailable); financial values published: 0`);
