/**
 * LANOVA Market Intelligence → other LANOVA modules: integration contract V1 (pure, Node and browser).
 *
 * A club context carries identity, sporting history and financial data points, each with its provenance. Consumers:
 *   - LANOVA Finance V1 (private app): REPORTED money data points may be shown as references next to the club's own
 *     figures. They never fill Finance inputs automatically: opening cash, revenue and costs stay the club's entries.
 *   - Player Intelligence: same club ids (LANOVA ids: es-* from the Spain registry, en-* here) → player records link
 *     to a club context by id; no player data is carried in a club context.
 *   - Advantage Lab / Recruitment: the context is information for the analyst; fees, wages and budgets remain
 *     user-supplied assumptions. No valuation or forecast is derived.
 *   - Shared Decision Workspace: the context can be attached to a decision as dated evidence (schema + updated date).
 * Validation is fail closed: a context with a simulated value, an unverified-rights value or a value without
 * provenance is rejected.
 */
import {validateDatapoint} from './schema.js';

export const CONTEXT_SCHEMA = 'lanova-market-club-context-v1';

export function clubContext(clubId, {clubs, standings, financials}) {
  const c = clubs.clubs.find(x => x.id === clubId); if (!c) throw new Error(`unknown club ${clubId}`);
  const history = standings.tables.filter(t => t.rows.some(r => r.club === clubId)).map(t => {
    const r = t.rows.find(x => x.club === clubId);
    return {competition: t.competition, season: t.season, status: t.status, position: r.position, sharedPositions: r.sharedPositions, played: r.played, points: r.points, goalDifference: r.goalDifference, note: t.note, provenance: t.provenance};
  }).sort((a, b) => a.season.localeCompare(b.season));
  const fin = financials.clubs.find(x => x.club === clubId);
  return {schema: CONTEXT_SCHEMA, updated: clubs.updated,
    club: {id: c.id, name: c.name, officialName: c.officialName, wikidataQid: c.wikidataQid, competition: c.competition, country: c.country, identity: c.identity, facts: c.facts},
    sporting: {current: history.find(h => h.season === clubs.season) ?? null, history, caveat: standings.caveat},
    financial: {reportingCurrency: fin.reportingCurrency, metrics: fin.metrics, status: financials.status},
    consumers: {
      finance: 'REPORTED money data points are references only; Finance inputs stay the club\'s own entries.',
      playerIntelligence: {clubId: c.id},
      advantageLab: 'Information for the analyst; fees, wages and budgets remain user-supplied assumptions.',
      decisionWorkspace: 'Attach as dated evidence (schema and updated date).'}};
}

/** All data points of a context (objects with a "nature" field). */
export function datapoints(ctx) {
  const out = []; const walk = o => { if (!o || typeof o !== 'object') return; if ('nature' in o && 'metric' in o) { out.push(o); return; } for (const v of Object.values(o)) walk(v); }; walk(ctx); return out;
}

export function validateContext(ctx, sources) {
  const errs = [];
  if (ctx?.schema !== CONTEXT_SCHEMA) errs.push('wrong schema');
  for (const dp of datapoints(ctx)) for (const p of validateDatapoint(dp, sources)) errs.push(`${dp.metric}: ${p}`);
  return errs;
}

/** What LANOVA Finance may show as references: REPORTED money data points only (none yet). Never Finance inputs. */
export function financeReferences(ctx) {
  return Object.values(ctx.financial.metrics).filter(m => m.nature === 'REPORTED' && m.unit === 'money' && m.value !== null)
    .map(m => ({metric: m.metric, value: m.value, currency: m.currency, accountingBasis: m.accountingBasis, period: m.period, source: m.source, use: 'reference only — not an input'}));
}
