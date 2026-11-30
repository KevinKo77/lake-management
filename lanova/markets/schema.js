/**
 * LANOVA Market Intelligence — shared data contract for every published data point (any sport, any market).
 *
 * A data point carries, besides its value:
 *   source         the registry id of the original source, and the exact reference (file, page, table, revision);
 *   period         the reporting period (start, end, label) — for a season, a fiscal year or a date;
 *   updated        when LANOVA last read the source (ISO date) and, if known, the source's own date;
 *   unit/currency  and, for money, the accounting basis (e.g. IFRS / Spanish GAAP / UK GAAP; reported currency);
 *   nature         REPORTED (published by the entity or its regulator) · OBSERVED (a fact such as a match result)
 *                  · DERIVED (computed by LANOVA from published data, formula given) · ESTIMATED (a model estimate,
 *                  never shown as fact) · UNAVAILABLE (value null; the reason is given). SIMULATED values are refused
 *                  in published data: simulations belong to user scenarios, not to Markets data;
 *   quality        VERIFIED (checked against an independent source) · SINGLE_SOURCE · UNVERIFIED · UNAVAILABLE;
 *   rights         the publication right, copied from the source registry at build time.
 * Validation is FAIL CLOSED: a value from a source whose publication rights are not "verified" is refused, and so is
 * any money value without currency and accounting basis. Unavailable data stay null — never 0.
 */
export const DATAPOINT_SCHEMA = 'lanova-market-datapoint-v1';
export const NATURES = Object.freeze(['REPORTED', 'OBSERVED', 'DERIVED', 'ESTIMATED', 'UNAVAILABLE']);
export const QUALITIES = Object.freeze(['VERIFIED', 'SINGLE_SOURCE', 'UNVERIFIED', 'UNAVAILABLE']);
export const RIGHTS = Object.freeze(['verified', 'pending-review', 'blocked', 'excluded']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
import {validateFinancial} from './financial-schema.js';

/** Validate the source registry. Throws on structural errors (fail closed). */
export function checkRegistry(reg) {
  const errs = [];
  if (reg?.schema !== 'lanova-market-source-registry-v1' || !Array.isArray(reg.sources)) throw new Error('source registry: invalid structure');
  const ids = new Set();
  for (const s of reg.sources) {
    if (!s.id || ids.has(s.id)) errs.push(`duplicate or missing id ${s.id}`); ids.add(s.id);
    if (!RIGHTS.includes(s.rights?.status)) errs.push(`${s.id}: rights.status must be one of ${RIGHTS.join(', ')}`);
    if (s.rights?.status === 'verified' && (!s.licence || !s.rights.evidence || !s.rights.reviewedOn || !Array.isArray(s.rights.permittedUses) || !s.rights.permittedUses.includes('public-display'))) errs.push(`${s.id}: a verified source needs licence, evidence, reviewedOn and permittedUses including public-display`);
    if (!s.accessedOn || !ISO.test(s.accessedOn)) errs.push(`${s.id}: accessedOn must be an ISO date`);
  }
  if (errs.length) throw new Error('source registry: ' + errs.join('; '));
  return new Map(reg.sources.map(s => [s.id, s]));
}

/** Returns the list of problems of one data point ([] = publishable). */
export function validateDatapoint(dp, sources, fin = {}) {
  const p = [];
  if (!dp || typeof dp !== 'object') return ['not an object'];
  if (!dp.metric) p.push('metric missing');
  if (!NATURES.includes(dp.nature)) p.push(`nature "${dp.nature}" not allowed (simulated values are never published)`);
  if (!QUALITIES.includes(dp.quality)) p.push(`quality "${dp.quality}" not allowed`);
  if (!dp.period?.label) p.push('period missing');
  if (!dp.updated?.read || !ISO.test(dp.updated.read)) p.push('updated.read must be an ISO date');
  if (dp.domain === 'financial' && fin.dictionary && !fin.dictionary.has(dp.metric)) p.push(`financial metric "${dp.metric}" is not in the normalised dictionary`);
  if (dp.nature === 'UNAVAILABLE') {
    if (dp.value !== null) p.push('an unavailable data point has value null, never 0 or a placeholder');
    if (!dp.reason) p.push('an unavailable data point states why');
    if (dp.quality !== 'UNAVAILABLE') p.push('quality must be UNAVAILABLE');
    for (const id of dp.pendingSources ?? []) if (!sources.has(id)) p.push(`unknown pending source ${id}`);
    return p;
  }
  if (dp.value === null || dp.value === undefined || (typeof dp.value === 'number' && !Number.isFinite(dp.value))) p.push('value missing: use nature UNAVAILABLE');
  const src = sources.get(dp.source?.id);
  if (!src) p.push(`unknown source ${dp.source?.id}`);
  else {
    if (src.rights.status !== 'verified') p.push(`source ${src.id} has publication rights "${src.rights.status}": value refused`);
    if (!dp.source.ref) p.push('source reference (file, page, revision) missing');
  }
  // Evidence: the exact document (file of a pinned release, archived revision…), its SHA-256, a record-level locator
  // and the transformation applied. Without it a value is refused, whatever its source and rights say.
  const ev = dp.evidence;
  if (!ev?.document?.id || !(ev.document.path || ev.document.url)) p.push('evidence.document (id and path or url) missing');
  else if (!/^[0-9a-f]{64}$/.test(ev.document.sha256 ?? '')) p.push('evidence.document.sha256 missing');
  if (!ev?.locator || (typeof ev.locator === 'object' && !Object.keys(ev.locator).length)) p.push('evidence.locator (record-level) missing');
  if (!ev?.transformation) p.push('evidence.transformation missing');
  if (dp.nature === 'DERIVED' && !dp.method) p.push('a derived value states its formula (method)');
  if (dp.nature === 'ESTIMATED' && !dp.method) p.push('an estimate states its model (method)');
  if (dp.unit === 'money') {
    if (!/^[A-Z]{3}$/.test(dp.currency ?? '')) p.push('money needs an ISO currency');
    if (!dp.accountingBasis) p.push('money needs an accounting basis (standard, reporting entity, gross/net)');
  }
  if (dp.domain === 'financial') p.push(...validateFinancial(dp, fin));
  return p;
}

/** Build an UNAVAILABLE data point (nothing invented). */
export const unavailable = ({metric, unit = null, currency = null, period, reason, pendingSources = [], read}) =>
  ({metric, value: null, unit, currency, nature: 'UNAVAILABLE', quality: 'UNAVAILABLE', period, updated: {read}, reason, pendingSources});
