/**
 * LANOVA Market Intelligence — financial data-point schema (V1). Ready for reported club accounts; no figure is
 * published until a source has verified publication rights (see data/source-registry.json).
 *
 * A non-null financial data point (domain "financial") must state:
 *   entity        the LEGAL reporting entity: legal name, registration id, jurisdiction, relation to the club
 *                 (e.g. "operating company", "parent", "SAD"), so that a club is never confused with its group;
 *   scope         "consolidated" or "standalone" accounts;
 *   standard      accounting standard (IFRS, UK GAAP FRS 102, Spanish GAAP PGC…) and the reported currency;
 *   period        structured reporting period: start, end (ISO dates), months, fiscal-year label;
 *   metric        an id of the normalised dictionary (data/financial-metrics.json), mapped from the line item of the
 *                 document (lineItem: the caption as printed, page or note);
 *   document      the exact document: id, type, version, publication date, url or archive, SHA-256;
 *   restatement   which earlier document/version this figure supersedes, and why (null if none);
 *   calculation   for DERIVED metrics only: formula over other data points (by id), checked by recomputation.
 * Pure functions; Node and browser.
 */
export const SCOPES = Object.freeze(['consolidated', 'standalone']);
export const DOCUMENT_TYPES = Object.freeze(['annual-accounts', 'annual-report', 'interim-accounts', 'regulatory-filing', 'league-report']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Problems of one financial data point. fin = {dictionary: Map(id → definition), documents: Map(id → document), datapoints: Map(id → dp)} */
export function validateFinancial(dp, fin = {}) {
  const p = [], def = fin.dictionary?.get(dp.metric);
  if (fin.dictionary && !def) p.push(`financial metric "${dp.metric}" is not in the normalised dictionary`);
  if (dp.value === null) return p;   // unavailable data points carry no entity or document (nothing was imported)
  if (def && def.unit !== dp.unit) p.push(`unit ${dp.unit} does not match the dictionary (${def.unit})`);
  const e = dp.entity ?? {};
  for (const k of ['legalName', 'registrationId', 'jurisdiction', 'relationToClub']) if (!e[k]) p.push(`entity.${k} missing`);
  if (!SCOPES.includes(dp.scope)) p.push('scope must be consolidated or standalone');
  if (!dp.standard?.name) p.push('standard.name (accounting standard) missing');
  if (dp.unit === 'money' && dp.standard?.reportedCurrency !== dp.currency) p.push('currency must equal the reported currency of the accounts');
  const per = dp.period ?? {};
  if (!ISO.test(per.start ?? '') || !ISO.test(per.end ?? '') || per.end <= per.start) p.push('period.start/end must be ISO dates, end after start');
  if (!Number.isInteger(per.months) || per.months < 1 || per.months > 24) p.push('period.months must be 1–24');
  if (!per.fiscalYear) p.push('period.fiscalYear label missing');
  if (dp.nature === 'REPORTED' && !dp.lineItem?.caption) p.push('lineItem.caption (as printed in the document) missing');
  const d = dp.document ?? {};
  if (!d.id || !DOCUMENT_TYPES.includes(d.type) || !Number.isInteger(d.version) || d.version < 1 || !ISO.test(d.publishedOn ?? '') || !(d.url || d.archive) || !/^[0-9a-f]{64}$/.test(d.sha256 ?? '')) p.push('document (id, type, version, publishedOn, url or archive, sha256) incomplete');
  if (fin.documents && d.id && !fin.documents.has(d.id)) p.push(`document ${d.id} is not in the document register`);
  if (!('restatement' in dp)) p.push('restatement must be stated (null when the figure supersedes nothing)');
  else if (dp.restatement !== null) {
    const prev = fin.documents?.get(dp.restatement.supersedes);
    if (!dp.restatement.supersedes || !dp.restatement.reason) p.push('restatement needs supersedes and reason');
    else if (fin.documents && !prev) p.push(`restatement supersedes unknown document ${dp.restatement.supersedes}`);
    else if (prev && !(prev.publishedOn < d.publishedOn || (prev.id === d.id && prev.version < d.version))) p.push('a restatement must come from a later document or a later version');
  }
  if (dp.nature === 'DERIVED') {
    const c = dp.calculation;
    if (!c?.formula || !Array.isArray(c.inputs) || !c.inputs.length) p.push('calculation (formula and input data-point ids) missing');
    else if (fin.datapoints) {
      const vals = c.inputs.map(id => fin.datapoints.get(id));
      if (vals.some(v => !v || v.value === null)) p.push('calculation input missing or unavailable');
      else if (vals.some(v => v.entity?.registrationId !== e.registrationId || v.period?.end !== per.end || v.scope !== dp.scope)) p.push('calculation inputs must share entity, period and scope');
      else if (def?.formula && c.formula === def.formula) {
        const v = def.compute(vals.map(x => x.value));
        if (Math.abs(v - dp.value) > 1e-9 * Math.max(1, Math.abs(v))) p.push(`calculation does not reproduce the value (${v} ≠ ${dp.value})`);
      } else p.push('formula differs from the dictionary definition');
    }
  }
  return p;
}

/** The dictionary file → Map; derived metrics get a compute function from a small whitelist (no eval). */
export function loadDictionary(json) {
  const FORMULAS = {'staffCosts / revenue': ([s, r]) => s / r};
  if (json?.schema !== 'lanova-financial-metrics-v1') throw new Error('financial metrics dictionary: invalid schema');
  return new Map(json.metrics.map(m => [m.id, {...m, compute: m.formula ? FORMULAS[m.formula] : null}]));
}
