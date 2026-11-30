/**
 * LANOVA Market Intelligence — league tables computed from match results (pure functions, Node and browser).
 * Spain (LaLiga, LaLiga 2): the existing RFEF engine (lanova/cases/ranking.js), unchanged.
 * Italy (Serie A): the same engine — FIGC NOIF art. 51 uses the same steps as RFEF art. 201 (points, head-to-head
 *   points, head-to-head goal difference, goal difference, goals scored); its last step is a drawing of lots (and,
 *   from 2022/23, a play-off match for the title or relegation), not fair play. Neither is in the data.
 *   From 2022/23 (FIGC CU 304/A and following), two clubs level on points for 1st or for the last relegation place play a
 *   play-off match BEFORE head-to-head applies; the match is not a league result, so those two share the positions.
 * England (Premier League, Championship): points, goal difference, goals scored; clubs still level share positions.
 * Germany (Bundesliga): points, goal difference, goals scored, then head-to-head points, head-to-head away goals and
 *   overall away goals (only when the head-to-head is complete); clubs still level share positions.
 * Remaining ties are never guessed. Points deductions are applied only when given (`adjust`, verified upstream);
 * without them a computed table can differ from the official one.
 */
import {standings as rfefStandings, tally, amongFrom} from '../cases/ranking.js';

export const RULES = Object.freeze({
  rfef: 'RFEF art. 201 (lanova/cases/ranking.js): points, head-to-head when complete, goal difference, goals scored; fair play unavailable → shared positions',
  figc: 'FIGC NOIF art. 51 (lanova/cases/ranking.js): points, head-to-head points and goal difference when complete, goal difference, goals scored; drawing of lots / play-off not in the data → shared positions',
  'points-gd-gf': 'points, goal difference, goals scored; clubs still level share positions (head-to-head and play-off not applied)',
  dfl: 'DFL: points, goal difference, goals scored, head-to-head points, head-to-head away goals, away goals (head-to-head only when complete); play-off not in the data → shared positions',
});

/**
 * fixtures: [{h, a, hg, ag}] with hg/ag null when not played. adjust: {team: points added or removed}.
 * Returns {rows, unresolved} like ranking.js; a row carries `adjustment` when its points were adjusted.
 */
export function computeTable(rule, teams, fixtures, adjust = {}, {season = null, relegationPlace = null} = {}) {
  const hasAdj = Object.keys(adjust).length > 0;
  if (rule === 'rfef' || rule === 'figc') {
    const t = rfefStandings(teams, fixtures, hasAdj ? {adjust} : {});
    if (rule === 'figc') for (const r of t.rows) if (/^unresolved/.test(r.decidedBy ?? '')) r.decidedBy = 'unresolved: drawing of lots or play-off match needed (not in the data)';
    if (rule === 'figc' && season && season >= '2022/23') playOffBoundaries(t, [1, relegationPlace ?? t.rows.length - 3]);
    return t;
  }
  if (rule !== 'points-gd-gf' && rule !== 'dfl') throw new Error(`unknown ranking rule ${rule}`);
  const t = tally(teams, fixtures);
  for (const [team, d] of Object.entries(adjust)) if (t[team]) { t[team].points += d; t[team].adjustment = d; }
  const key = r => [r.points, r.gd, r.gf];
  const sorted = Object.values(t).sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.team.localeCompare(b.team));
  const blocks = []; let i = 0;
  while (i < sorted.length) {
    let j = i + 1; while (j < sorted.length && key(sorted[j]).every((v, k) => v === key(sorted[i])[k])) j++;
    const group = sorted.slice(i, j).map(r => r.team);
    blocks.push(...(rule === 'dfl' && group.length > 1 ? dflTie(group, fixtures) : [{teams: group, decidedBy: group.length > 1 ? null : null}]));
    i = j;
  }
  const rows = [], unresolved = []; let pos = 1;
  for (const b of blocks) {
    const shared = b.teams.length > 1 ? [pos, pos + b.teams.length - 1] : null;
    if (shared) unresolved.push({teams: b.teams, positions: shared});
    for (const team of b.teams) rows.push({...t[team], position: pos, sharedPositions: shared, decidedBy: shared ? (rule === 'dfl' ? 'level on every DFL criterion available in the data' : 'level on points, goal difference and goals scored') : b.decidedBy});
    pos += b.teams.length;
  }
  return {rows, unresolved};
}

/** DFL steps after points, goal difference and goals scored, for a group of clubs level on those three. */
function dflTie(group, fixtures) {
  const among = amongFrom(fixtures)(new Set(group));
  const complete = among.length === group.length * (group.length - 1) && among.every(m => m.hg !== null && m.hg !== undefined);
  if (!complete) return [{teams: [...group].sort(), decidedBy: null}];
  const h2h = tally(group, among), awayH2H = Object.fromEntries(group.map(g => [g, 0])), away = Object.fromEntries(group.map(g => [g, 0]));
  for (const m of among) awayH2H[m.a] += m.ag;
  for (const m of fixtures) if (m.hg !== null && m.hg !== undefined && m.a in away) away[m.a] += m.ag;
  const criteria = [['head-to-head points', g => h2h[g].points], ['head-to-head away goals', g => awayH2H[g]], ['away goals', g => away[g]]];
  const split = (grp, k) => {
    if (grp.length === 1) return [{teams: grp, decidedBy: criteria[Math.max(0, k - 1)][0]}];
    for (let c = k; c < criteria.length; c++) {
      const [name, f] = criteria[c], vals = [...new Set(grp.map(f))].sort((x, y) => y - x);
      if (vals.length < 2) continue;
      return vals.flatMap(v => { const sub = grp.filter(g => f(g) === v); return sub.length === 1 ? [{teams: sub, decidedBy: name}] : split(sub, c + 1); });
    }
    return [{teams: [...grp].sort(), decidedBy: null}];
  };
  return split([...group].sort(), 0);
}

/** FIGC from 2022/23: exactly two clubs level on points across the title (1–2) or the last safe/relegation boundary
 * (p–p+1, p = 17 in a 20-club league) are separated by a play-off match, not by head-to-head; without that match in
 * the data they share the two positions. */
function playOffBoundaries(t, boundaries) {
  for (const p of boundaries) {
    const a = t.rows.find(r => r.position === p && !r.sharedPositions), b = t.rows.find(r => r.position === p + 1 && !r.sharedPositions);
    if (!a || !b || a.points !== b.points || t.rows.filter(r => r.points === a.points).length !== 2) continue;
    for (const r of [a, b]) Object.assign(r, {position: p, sharedPositions: [p, p + 1], decidedBy: 'unresolved: play-off match required (FIGC, from 2022/23); not a league result, not in the data'});
    t.unresolved.push({teams: [a.team, b.team], positions: [p, p + 1]});
  }
}
