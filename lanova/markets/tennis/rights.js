/**
 * LANOVA Markets · Tennis — publication-rights controls (pure, Node and browser). FAIL CLOSED.
 *
 * Three states for every value shown:
 *   available   its source has publication rights "verified" in the registry (and permits public display);
 *   restricted  the value exists in a source whose rights are not verified (pending-review, blocked, excluded):
 *               it is removed before anything is published or displayed — only the fact that it is restricted remains;
 *   unavailable no source holds it (value null, reason given).
 * A player whose identity comes from a restricted source is not shown at all (a name is a published fact too).
 * Rankings and match lists whose provenance is restricted are removed as a whole.
 * Fixture datasets (fictional test data) can be displayed only as fixtures, never published as Markets data.
 */
import {TENNIS_SCHEMA} from './contracts.js';

export const isVerified = (dp, sources) => !!dp && sources.get(dp.source?.id)?.rights?.status === 'verified' && sources.get(dp.source.id).rights.permittedUses?.includes('public-display');
const restrict = (dp, sources) => ({metric: dp.metric, value: null, unit: dp.unit ?? null, currency: dp.currency ?? null, nature: 'UNAVAILABLE', quality: 'UNAVAILABLE', period: dp.period, updated: dp.updated,
  reason: `publication rights not verified for source ${dp.source?.id} (${sources.get(dp.source?.id)?.rights?.status ?? 'unknown source'}): value withheld`, pendingSources: sources.has(dp.source?.id) ? [dp.source.id] : [], availability: 'restricted'});
/** A data point as it may be shown: unchanged when available, withheld when restricted, as-is when unavailable. */
export const gate = (dp, sources) => (!dp ? null : dp.nature === 'UNAVAILABLE' || dp.value === null ? {...dp, availability: dp.availability ?? 'unavailable'} : isVerified(dp, sources) ? {...dp, availability: 'available'} : restrict(dp, sources));

/** The dataset as it may be shown or published: every restricted value removed. Returns {view, withheld}. */
export function publicView(ds, sources) {
  if (ds?.schema !== TENNIS_SCHEMA) throw new Error('not a tennis dataset');
  const withheld = {players: 0, values: 0, rankings: 0, matches: 0};
  const players = [];
  for (const pl of ds.players ?? []) {
    if (!isVerified(pl.identity, sources)) { withheld.players++; continue; }
    const g = dp => { const out = gate(dp, sources); if (out?.availability === 'restricted') withheld.values++; return out; };
    players.push({...pl, identity: g(pl.identity), birthDate: g(pl.birthDate), nationality: g(pl.nationality), prizeMoney: Object.fromEntries(Object.entries(pl.prizeMoney ?? {}).map(([k, dp]) => [k, g(dp)]))});
  }
  const shown = new Set(players.map(p => p.id));
  const rankings = (ds.rankings ?? []).filter(r => { const ok = isVerified(r.provenance, sources); if (!ok) withheld.rankings++; return ok; })
    .map(r => ({...r, entries: r.entries.filter(e => shown.has(e.player))}));
  const matchesOk = isVerified(ds.matchesProvenance, sources);
  if (!matchesOk) withheld.matches = (ds.matches ?? []).length;
  const matches = matchesOk ? (ds.matches ?? []).filter(m => shown.has(m.winner) && shown.has(m.loser)) : [];
  const tournaments = (ds.tournaments ?? []).map(t => ({...t, editions: (t.editions ?? []).map(e => ({...e, prizeMoney: gate(e.prizeMoney, sources)}))}));
  return {view: {...ds, players, rankings, matches, tournaments, matchesProvenance: matchesOk ? ds.matchesProvenance : gate(ds.matchesProvenance, sources), withheld}, withheld};
}

/** Availability per section, for the coverage view: counts of available / restricted / unavailable values. */
export function availability(view) {
  const count = dps => { const c = {available: 0, restricted: 0, unavailable: 0}; for (const dp of dps) if (dp) c[dp.availability ?? 'unavailable']++; return c; };
  const pl = view.players ?? [];
  return {
    players: {shown: pl.length, withheld: view.withheld?.players ?? 0},
    birthDates: count(pl.map(p => p.birthDate)), nationalities: count(pl.map(p => p.nationality)),
    prizeMoneyYtd: count(pl.map(p => p.prizeMoney?.ytd)), prizeMoneyCareer: count(pl.map(p => p.prizeMoney?.career)),
    rankingSnapshots: {available: (view.rankings ?? []).length, restricted: view.withheld?.rankings ?? 0},
    matches: {available: (view.matches ?? []).length, restricted: view.withheld?.matches ?? 0},
    tournaments: {available: (view.tournaments ?? []).length},
  };
}

/**
 * May this dataset be committed as PUBLIC Markets data? Problems ([] = yes): not a fixture, and every value present
 * comes from a source verified for public display and approved by the tennis publication manifest.
 */
export function publicationProblems(ds, sources, approvedSources) {
  const p = [];
  if (ds?.fixture) p.push('fixture (fictional) data can never be published as Markets data');
  const walk = (o, where) => {
    if (!o || typeof o !== 'object') return;
    if ('metric' in o && 'nature' in o) {
      if (o.value !== null && o.value !== undefined) {
        if (!isVerified(o, sources)) p.push(`${where}: source ${o.source?.id} has no verified publication rights`);
        else if (!approvedSources.includes(o.source.id)) p.push(`${where}: source ${o.source.id} is not approved by the tennis publication manifest`);
      }
      return;
    }
    for (const [k, v] of Object.entries(o)) walk(v, `${where}/${k}`);
  };
  walk(ds, 'dataset');
  for (const pl of ds?.players ?? []) if (!pl.identity || pl.identity.value === null) p.push(`player ${pl.id}: identity without a source`);
  if ((ds?.rankings ?? []).length && (ds.rankings.some(r => !r.provenance || r.provenance.value === null))) p.push('rankings without provenance');
  if ((ds?.matches ?? []).length && (!ds.matchesProvenance || ds.matchesProvenance.value === null)) p.push('matches without provenance');
  return p;
}
