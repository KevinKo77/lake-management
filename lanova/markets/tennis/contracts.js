/**
 * LANOVA Markets · Tennis — data contracts V1 (pure functions, Node and browser).
 *
 * Tennis reuses the Markets data-point contract (lanova/markets/schema.js: source, period, nature, quality, evidence,
 * rights; fail closed). This module adds the tennis entities around those data points:
 *   player       stable LANOVA id, tour ids, identity facts (name, birth date, sporting nationality)
 *   tournament   stable id, category, surface, indoor/outdoor, location; editions by season
 *   ranking      dated snapshots (rank, points) per player and tour — historical rankings are a list of snapshots
 *   match        one result: edition, round, players, score by set, completion (completed, retired, walkover…)
 *   participation  a player's entry in an edition (entry type, seed, round reached), derived from matches or draws
 *   prize money  REPORTED money data points (year to date, career), gross official prize money — not income
 * Nothing here estimates, scores or forecasts: quantitative methodology is out of scope until validated.
 * Every value is a data point; a value from a source without verified publication rights is never published (see
 * rights.js). Unavailable data stay null with a reason.
 */
import {validateDatapoint} from '../schema.js';

export const TENNIS_SCHEMA = 'lanova-tennis-dataset-v1';
export const TOURS = Object.freeze(['ATP', 'WTA', 'ITF']);
export const SURFACES = Object.freeze(['hard', 'clay', 'grass', 'carpet']);
export const CATEGORIES = Object.freeze(['grand-slam', 'tour-finals', 'masters-1000', '500', '250', 'challenger', 'itf', 'team', 'olympics', 'other']);
export const ROUNDS = Object.freeze(['Q1', 'Q2', 'Q3', 'R128', 'R64', 'R32', 'R16', 'QF', 'SF', 'F', 'RR', '3P']);
export const COMPLETIONS = Object.freeze(['completed', 'retired', 'walkover', 'defaulted', 'abandoned']);
export const ENTRY_TYPES = Object.freeze(['direct', 'seeded', 'qualifier', 'lucky-loser', 'wildcard', 'protected-ranking', 'special-exempt', 'alternate']);
export const AVAILABILITY = Object.freeze(['available', 'unavailable', 'restricted']);
const ISO = /^\d{4}-\d{2}-\d{2}$/, ID = /^[a-z0-9][a-z0-9-]*$/;

/** Stable LANOVA player id from a tour id: never from a name (names change, transliterations differ). */
export const playerId = (tour, tourId) => `tn-${tour.toLowerCase()}-${String(tourId).toLowerCase()}`;
/** ATP player ids are 4 characters (letters and digits), e.g. "GJ37". */
export const TOUR_ID = Object.freeze({ATP: /^[A-Z0-9]{4}$/, WTA: /^\d{1,7}$/, ITF: /^\d{6,9}$/});

/** Age in completed years on a date — DERIVED, formula stated; null when the birth date is unknown. */
export function ageOn(birthDate, onDate) {
  if (!ISO.test(birthDate ?? '') || !ISO.test(onDate ?? '')) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number), [y, m, d] = onDate.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/**
 * One set: [games won by player A, by player B] with an optional tie-break [a, b]. Valid sets: 6–0…6–4, 7–5, 7–6 with a
 * tie-break (to 7, two clear; or a final-set match tie-break to 10, two clear). An unfinished set is allowed only as the
 * last set of a retired, defaulted or abandoned match.
 */
export function setProblems(set, {final = false, unfinishedAllowed = false, matchTieBreak = 0} = {}) {
  const [a, b, tb] = set; const p = [];
  if (![a, b].every(n => Number.isInteger(n) && n >= 0 && n <= 99)) return ['games must be integers'];
  const hi = Math.max(a, b), lo = Math.min(a, b);
  const finished = (hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || (lo === 6 && !(final && matchTieBreak === 0)))) || (final && !matchTieBreak && hi >= 6 && hi - lo === 2 && lo >= 5);   // advantage final set
  if (!finished) { if (!unfinishedAllowed) p.push(`${a}–${b} is not a finished set`); return p; }
  if (hi === 7 && lo === 6) {
    if (!Array.isArray(tb) || tb.length !== 2 || !tb.every(Number.isInteger)) { p.push('a 7–6 set needs its tie-break score'); return p; }
    const target = final && matchTieBreak ? matchTieBreak : 7, [wa, wb] = a > b ? tb : [tb[1], tb[0]];
    if (!(wa >= target && wa - wb >= 2 && (wa === target ? wb <= target - 2 : wa - wb === 2))) p.push(`tie-break ${tb.join('–')} does not decide a set won ${a}–${b} (to ${target})`);
  } else if (tb !== undefined && tb !== null) p.push('tie-break given for a set without one');
  return p;
}

/** Problems of one match ([] = valid). bestOf 3 or 5; finalSetTieBreak: 0 (advantage), 7 or 10. */
export function matchProblems(m, {players, editions} = {}) {
  const p = [];
  if (!ID.test(m.id ?? '')) p.push('id missing or not a stable id');
  if (editions && !editions.has(m.edition)) p.push(`unknown edition ${m.edition}`);
  if (!ROUNDS.includes(m.round)) p.push(`round ${m.round} not allowed`);
  if (m.date !== null && !ISO.test(m.date ?? '')) p.push('date must be an ISO date or null');
  if (!SURFACES.includes(m.surface)) p.push(`surface ${m.surface} not allowed`);
  if (!m.winner || !m.loser || m.winner === m.loser) p.push('winner and loser must be two players');
  if (players) for (const k of ['winner', 'loser']) if (m[k] && !players.has(m[k])) p.push(`unknown ${k} ${m[k]}`);
  if (!COMPLETIONS.includes(m.completion)) p.push(`completion ${m.completion} not allowed`);
  if (m.completion === 'walkover') { if (m.score?.length) p.push('a walkover has no score'); return p; }
  const sets = m.score ?? [], need = m.bestOf === 5 ? 3 : m.bestOf === 3 ? 2 : null;
  if (!need) { p.push('bestOf must be 3 or 5'); return p; }
  if (!sets.length) { p.push('score missing'); return p; }
  let w = 0, l = 0;
  sets.forEach((s, i) => {
    const last = i === sets.length - 1, final = i === m.bestOf - 1;
    p.push(...setProblems(s, {final, unfinishedAllowed: last && m.completion !== 'completed', matchTieBreak: final ? m.finalSetTieBreak ?? 7 : 0}).map(x => `set ${i + 1}: ${x}`));
    const fin = setProblems(s, {final, matchTieBreak: final ? m.finalSetTieBreak ?? 7 : 0}).length === 0;
    if (fin) { if (s[0] > s[1]) w++; else l++; }
    if (!last && (w === need || l === need)) p.push('sets after the match was decided');
  });
  // scores are written from the winner's side
  if (m.completion === 'completed' && (w !== need || l >= need)) p.push(`a completed best-of-${m.bestOf} match is won ${need} sets to fewer (winner first): got ${w}–${l}`);
  if (m.completion !== 'completed' && w >= need) p.push('an unfinished match already has a winner on sets');
  return p;
}

const dpOk = (dp, sources, where, out) => { if (dp) for (const x of validateDatapoint(dp, sources)) out.push(`${where}: ${x}`); };

/**
 * Problems of a whole dataset ([] = valid). `sources` is the Map from checkRegistry.
 * structureOnly: check the structure and provenance of every value but not its publication rights (for private
 * ingestion of a restricted source); publication is decided separately by rights.js.
 */
export function validateDataset(ds, sourcesIn, {structureOnly = false} = {}) {
  const p = [];
  const sources = structureOnly ? new Map([...sourcesIn].map(([k, v]) => [k, {...v, rights: {...v.rights, status: 'verified'}}])) : sourcesIn;
  if (ds?.schema !== TENNIS_SCHEMA) return ['wrong schema'];
  if (!ISO.test(ds.asOf ?? '')) p.push('asOf must be an ISO date');
  const players = new Map(), editions = new Map(), tours = new Set();
  for (const pl of ds.players ?? []) {
    const w = `player ${pl.id}`;
    if (players.has(pl.id)) p.push(`${w}: duplicate id`); players.set(pl.id, pl);
    if (!TOURS.includes(pl.tour)) p.push(`${w}: tour ${pl.tour} not allowed`);
    else if (!TOUR_ID[pl.tour].test(pl.tourId ?? '')) p.push(`${w}: ${pl.tour} id "${pl.tourId}" has not the tour's format`);
    else if (pl.id !== playerId(pl.tour, pl.tourId)) p.push(`${w}: id must be ${playerId(pl.tour, pl.tourId)} (stable, from the tour id)`);
    const key = `${pl.tour}:${pl.tourId}`; if (tours.has(key)) p.push(`${w}: tour id ${key} used twice`); tours.add(key);
    if (!pl.name) p.push(`${w}: name missing`);
    if (pl.wikidataQid != null && !/^Q\d+$/.test(pl.wikidataQid)) p.push(`${w}: wikidataQid must be Q…`);
    for (const k of ['birthDate', 'nationality']) dpOk(pl[k], sources, `${w}.${k}`, p);
    if (pl.birthDate?.value != null && !ISO.test(pl.birthDate.value)) p.push(`${w}.birthDate: ISO date expected`);
    if (pl.nationality?.value != null && !/^[A-Z]{3}$/.test(pl.nationality.value)) p.push(`${w}.nationality: a 3-letter sporting nationality code (as listed by the tour) expected`);
    for (const [k, dp] of Object.entries(pl.prizeMoney ?? {})) {
      dpOk(dp, sources, `${w}.prizeMoney.${k}`, p);
      if (dp.value !== null && (dp.unit !== 'money' || !Number.isFinite(dp.value) || dp.value < 0)) p.push(`${w}.prizeMoney.${k}: a non-negative money value expected`);
      if (dp.value !== null && dp.nature !== 'REPORTED') p.push(`${w}.prizeMoney.${k}: prize money is REPORTED by the tour, never estimated`);
    }
  }
  for (const t of ds.tournaments ?? []) {
    const w = `tournament ${t.id}`;
    if (!ID.test(t.id ?? '')) p.push(`${w}: stable id expected`);
    if (!CATEGORIES.includes(t.category)) p.push(`${w}: category ${t.category} not allowed`);
    for (const e of t.editions ?? []) {
      const ew = `${w} ${e.season}`;
      if (editions.has(e.id)) p.push(`${ew}: duplicate edition id`); editions.set(e.id, {...e, tournament: t.id});
      if (!SURFACES.includes(e.surface)) p.push(`${ew}: surface ${e.surface} not allowed`);
      if (typeof e.indoor !== 'boolean') p.push(`${ew}: indoor must be true or false`);
      if (!ISO.test(e.start ?? '') || !ISO.test(e.end ?? '') || e.end < e.start) p.push(`${ew}: start/end ISO dates, end not before start`);
      if (![3, 5].includes(e.bestOf)) p.push(`${ew}: bestOf must be 3 or 5`);
      dpOk(e.prizeMoney, sources, `${ew}.prizeMoney`, p);
    }
  }
  for (const r of ds.rankings ?? []) {
    const w = `ranking ${r.tour} ${r.date}`;
    if (!ISO.test(r.date ?? '') || !TOURS.includes(r.tour)) p.push(`${w}: tour and ISO date expected`);
    const seen = new Set();
    for (const e of r.entries ?? []) {
      if (!players.has(e.player)) p.push(`${w}: unknown player ${e.player}`);
      if (seen.has(e.player)) p.push(`${w}: ${e.player} listed twice`); seen.add(e.player);
      if (!Number.isInteger(e.rank) || e.rank < 1) p.push(`${w}: rank of ${e.player} must be a positive integer`);
      if (!Number.isInteger(e.points) || e.points < 0) p.push(`${w}: points of ${e.player} must be a non-negative integer`);
    }
    const sorted = [...(r.entries ?? [])].sort((a, b) => a.rank - b.rank);
    for (let i = 1; i < sorted.length; i++) if (sorted[i].points > sorted[i - 1].points) p.push(`${w}: rank ${sorted[i].rank} has more points than rank ${sorted[i - 1].rank}`);
    dpOk(r.provenance, sources, `${w}.provenance`, p);
  }
  for (const m of ds.matches ?? []) {
    p.push(...matchProblems(m, {players, editions}).map(x => `match ${m.id}: ${x}`));
    const e = editions.get(m.edition);
    if (e && m.surface !== e.surface) p.push(`match ${m.id}: surface differs from its edition`);
    if (e && m.bestOf !== e.bestOf) p.push(`match ${m.id}: bestOf differs from its edition`);
    if (e && m.date && (m.date < e.start || m.date > e.end)) p.push(`match ${m.id}: date outside its edition`);
  }
  dpOk(ds.matchesProvenance, sources, 'matches.provenance', p);
  return p;
}

/* ------------------------------------------------------------------ derived views (descriptive only, no model) */

/** Ranking history of one player: [{date, rank, points}] sorted by date. */
export const rankingHistory = (ds, id) => (ds.rankings ?? []).map(r => ({date: r.date, tour: r.tour, ...(r.entries.find(e => e.player === id) ?? {})})).filter(x => x.rank).map(({date, tour, rank, points}) => ({date, tour, rank, points})).sort((a, b) => a.date.localeCompare(b.date));

/** Win–loss by surface (walkovers are not counted as played, as tours do). */
export function recordBySurface(ds, id) {
  const out = Object.fromEntries(SURFACES.map(s => [s, {won: 0, lost: 0}]));
  for (const m of ds.matches ?? []) if (m.completion !== 'walkover' && (m.winner === id || m.loser === id)) out[m.surface][m.winner === id ? 'won' : 'lost']++;
  return out;
}

/** Participation by edition: rounds played, round reached and result ("W" for the title), from the matches present. */
export function participation(ds, id) {
  const order = ROUNDS, eds = new Map((ds.tournaments ?? []).flatMap(t => (t.editions ?? []).map(e => [e.id, {...e, tournament: t}])));
  const by = new Map();
  for (const m of ds.matches ?? []) if (m.winner === id || m.loser === id) { if (!by.has(m.edition)) by.set(m.edition, []); by.get(m.edition).push(m); }
  return [...by.entries()].map(([ed, ms]) => {
    const e = eds.get(ed), last = ms.slice().sort((a, b) => order.indexOf(b.round) - order.indexOf(a.round))[0];
    const result = last.winner === id && last.round === 'F' ? 'W' : last.winner === id ? `${last.round} (won; later rounds not in the data)` : last.round;
    return {edition: ed, tournament: e?.tournament.id, name: e?.tournament.name, season: e?.season, surface: e?.surface, category: e?.tournament.category, matches: ms.length, won: ms.filter(m => m.winner === id && m.completion !== 'walkover').length, result};
  }).sort((a, b) => (eds.get(a.edition)?.start ?? '').localeCompare(eds.get(b.edition)?.start ?? ''));
}

/** Results of one edition grouped by round (draw view from the matches present; a missing match stays missing). */
export function editionResults(ds, editionId) {
  const ms = (ds.matches ?? []).filter(m => m.edition === editionId);
  return ROUNDS.filter(r => ms.some(m => m.round === r)).map(r => ({round: r, matches: ms.filter(m => m.round === r)}));
}

/** A score as text, winner first: "6–4 7–6(5)". */
export const scoreText = m => (m.completion === 'walkover' ? 'w/o' : m.score.map(([a, b, tb]) => `${a}–${b}${tb ? `(${Math.min(...tb)})` : ''}`).join(' ') + (m.completion === 'retired' ? ' ret.' : m.completion === 'defaulted' ? ' def.' : m.completion === 'abandoned' ? ' aband.' : ''));
