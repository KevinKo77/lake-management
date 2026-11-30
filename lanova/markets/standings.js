/**
 * LANOVA Market Intelligence — league tables computed from match results (pure functions, Node and browser).
 * Spain (LaLiga, LaLiga 2): the existing RFEF engine (lanova/cases/ranking.js), unchanged.
 * England (Premier League): points, goal difference, goals scored; clubs still level share their positions — the
 * head-to-head and play-off steps of the Premier League handbook are not applied and are never guessed.
 * Points deductions and other sanctions are NOT in the source: computed tables can differ from official ones.
 */
import {standings as rfefStandings, tally} from '../cases/ranking.js';

export const RULES = Object.freeze({
  rfef: 'RFEF art. 201 (lanova/cases/ranking.js): points, head-to-head when complete, goal difference, goals scored; fair play unavailable → shared positions',
  'points-gd-gf': 'points, goal difference, goals scored; clubs still level share positions (head-to-head and play-off not applied)',
});

/** fixtures: [{h, a, hg, ag}] with hg/ag null when not played. Returns {rows, unresolved} like ranking.js. */
export function computeTable(rule, teams, fixtures) {
  if (rule === 'rfef') return rfefStandings(teams, fixtures);
  if (rule !== 'points-gd-gf') throw new Error(`unknown ranking rule ${rule}`);
  const t = tally(teams, fixtures), key = r => [r.points, r.gd, r.gf];
  const sorted = Object.values(t).sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.team.localeCompare(b.team));
  const rows = [], unresolved = []; let i = 0;
  while (i < sorted.length) {
    let j = i + 1; while (j < sorted.length && key(sorted[j]).every((v, k) => v === key(sorted[i])[k])) j++;
    const shared = j - i > 1 ? [i + 1, j] : null;
    if (shared) unresolved.push({teams: sorted.slice(i, j).map(r => r.team), positions: shared});
    for (let k = i; k < j; k++) rows.push({...sorted[k], position: i + 1, sharedPositions: shared, decidedBy: shared ? 'level on points, goal difference and goals scored' : null});
    i = j;
  }
  return {rows, unresolved};
}
