/**
 * Quantitative engine interface V1 — the contract through which GPT Work's VALIDATED models will be connected.
 * LANOVA implements no model here: no probability, forecast or optimisation formula. This module only
 *   1. builds a reproducible request from a workspace and a scenario (canonical inputs + SHA-256),
 *   2. refuses to call any model that is not in the reviewed registry (approved-models.json, empty today),
 *   3. validates every response (schema, versions, probabilities, distributions, intervals, missing data) and
 *      refuses outputs for entries that eligibility marked blocked or ineligible (fail closed),
 *   4. records hashes so that a decision can be re-run and compared.
 *
 * Request  {interface, requestId, model{id,version}, regulations[id@version], contractVersion, inputs, inputHash, seed}
 * Response {interface, requestId, model{id,version}, regulations[], status: ok | insufficient-data | out-of-scope,
 *           missing[{field, reason}], outputs[{kind, subject, estimate, uncertainty, assumptions[]}],
 *           reproducibility{seed, inputHash, deterministic}}
 *   estimate: {type: 'probability', value} · {type: 'distribution', support: [..], probabilities: [..]} ·
 *             {type: 'quantiles', levels: [..], values: [..]} · {type: 'point', value, unit}
 *   uncertainty (required for every output): {method, interval: [lo, hi], level} or {method: 'distribution'}
 */
import {CONTRACT_VERSION, validateWorkspace} from './contracts.js';
import {evaluateScenario} from './planning.js';
import {canonical, sha256} from './hash.js';

export const ENGINE_INTERFACE = 'lanova-tennis-engine-interface-v1';
export const OUTPUT_KINDS = Object.freeze(['entry-acceptance', 'round-reached', 'ranking-points', 'ranking-position', 'prize-money', 'expected-cost']);
export const STATUSES = Object.freeze(['ok', 'insufficient-data', 'out-of-scope']);

/** Problems of the approved-model registry; an entry needs its specification, validation evidence and reviewer. */
export function registryProblems(reg) {
  const p = [];
  if (reg?.schema !== 'lanova-tennis-approved-models-v1' || !Array.isArray(reg.models)) return ['approved-model registry: invalid'];
  for (const m of reg.models) {
    if (!m.id || !/^\d+\.\d+\.\d+$/.test(m.version ?? '')) p.push(`${m.id}: id and semantic version required`);
    if (!m.specification || !m.validationReport || !m.reviewedBy || !m.reviewedOn) p.push(`${m.id}@${m.version}: specification, validationReport, reviewedBy and reviewedOn required`);
    if (!Array.isArray(m.outputs) || m.outputs.some(k => !OUTPUT_KINDS.includes(k))) p.push(`${m.id}@${m.version}: outputs must be among ${OUTPUT_KINDS.join(', ')}`);
    if (!Array.isArray(m.regulations) || !m.regulations.length) p.push(`${m.id}@${m.version}: the regulation versions it was validated for are required`);
  }
  return p;
}

/** A reproducible request. Inputs are the scenario's evaluated, deterministic facts (never personal free text). */
export async function buildRequest(ws, scenarioId, model, {seed = 1} = {}) {
  const problems = validateWorkspace(ws); if (problems.length) throw new Error(`invalid workspace: ${problems[0]}`);
  const s = ws.scenarios.find(x => x.id === scenarioId); if (!s) throw new Error(`unknown scenario ${scenarioId}`);
  const ev = evaluateScenario(ws, s);
  const inputs = {asOf: ws.asOf, tour: ws.player.tour, currentRanking: ws.player.currentRanking, protectedRanking: ws.player.protectedRanking?.status === 'none' ? null : {status: ws.player.protectedRanking.status, rank: ws.player.protectedRanking.rank, usesRemaining: ws.player.protectedRanking.usesRemaining, validUntil: ws.player.protectedRanking.validUntil, regulation: ws.player.protectedRanking.regulation},
    pointsLedger: ws.pointsLedger, scenario: s, entries: ev.entries.filter(e => !e.rest).map(e => ({tournament: e.tournament, week: e.week, route: e.route, eligibility: e.eligibility.status, calendar: ws.calendar.find(t => t.id === e.tournament)}))};
  const regulations = [...new Set([ws.player.protectedRanking?.regulation, ...ws.calendar.map(t => t.pointsTable?.regulation)].filter(Boolean))].sort();
  return {interface: ENGINE_INTERFACE, contractVersion: CONTRACT_VERSION, requestId: `${scenarioId}-${(await sha256(canonical(inputs))).slice(0, 16)}-${seed}`, model, regulations, inputs, inputHash: await sha256(canonical(inputs)), seed};
}

const close = (a, b) => Math.abs(a - b) <= 1e-9;
/** Problems of a response to a request ([] = acceptable). */
export function responseProblems(req, res, reg) {
  const p = [], m = (reg?.models ?? []).find(x => x.id === req.model?.id && x.version === req.model?.version);
  if (!m) p.push(`model ${req.model?.id}@${req.model?.version} is not in the approved-model registry`);
  if (res?.interface !== ENGINE_INTERFACE) p.push('response: wrong interface');
  if (res?.requestId !== req.requestId) p.push('response: requestId does not match');
  if (res?.model?.id !== req.model?.id || res?.model?.version !== req.model?.version) p.push('response: model id/version differ from the request');
  if (JSON.stringify([...(res?.regulations ?? [])].sort()) !== JSON.stringify(req.regulations)) p.push('response: regulation versions differ from the request');
  if (m && req.regulations.some(r => !m.regulations.includes(r))) p.push(`model not validated for regulation(s) ${req.regulations.filter(r => !m.regulations.includes(r)).join(', ')}`);
  if (res?.reproducibility?.inputHash !== req.inputHash || res?.reproducibility?.seed !== req.seed) p.push('response: input hash or seed differ (not reproducible)');
  if (!STATUSES.includes(res?.status)) p.push('response: status ok, insufficient-data or out-of-scope');
  if (res?.status !== 'ok') { if (res?.outputs?.length) p.push('response: no output may accompany a non-ok status'); if (res?.status === 'insufficient-data' && !res?.missing?.length) p.push('response: insufficient-data lists the missing fields'); return p; }
  const blocked = new Set(req.inputs.entries.filter(e => e.eligibility === 'blocked' || e.eligibility === 'ineligible').map(e => e.tournament));
  for (const [i, o] of (res.outputs ?? []).entries()) {
    const q = `outputs[${i}]`;
    if (!OUTPUT_KINDS.includes(o.kind) || (m && !m.outputs.includes(o.kind))) p.push(`${q}: kind ${o.kind} not declared for the model`);
    if (blocked.has(o.subject?.tournament)) p.push(`${q}: output for ${o.subject.tournament}, whose entry is blocked or ineligible (fail closed)`);
    const e = o.estimate ?? {};
    if (e.type === 'probability') { if (!(e.value >= 0 && e.value <= 1)) p.push(`${q}: probability outside [0, 1]`); }
    else if (e.type === 'distribution') { if (!Array.isArray(e.support) || !Array.isArray(e.probabilities) || e.support.length !== e.probabilities.length || e.probabilities.some(x => !(x >= 0 && x <= 1)) || !close(e.probabilities.reduce((s, x) => s + x, 0), 1)) p.push(`${q}: a distribution has matching support and probabilities summing to 1`); }
    else if (e.type === 'quantiles') { if (!Array.isArray(e.levels) || !Array.isArray(e.values) || e.levels.length !== e.values.length || e.levels.some((l, k) => !(l > 0 && l < 1) || (k && l <= e.levels[k - 1])) || e.values.some((x, k) => k && x < e.values[k - 1])) p.push(`${q}: quantile levels in (0,1) increasing and values non-decreasing`); }
    else if (e.type === 'point') { if (typeof e.value !== 'number' || !e.unit) p.push(`${q}: a point estimate has a value and a unit`); }
    else p.push(`${q}: estimate type probability, distribution, quantiles or point`);
    const u = o.uncertainty;
    if (!u?.method) p.push(`${q}: uncertainty is required for every output`);
    else if (u.method !== 'distribution' && (!Array.isArray(u.interval) || u.interval.length !== 2 || u.interval[0] > u.interval[1] || !(u.level > 0 && u.level < 1))) p.push(`${q}: uncertainty interval [lo, hi] with a level in (0,1)`);
    if (e.type === 'point' && u?.interval && (e.value < u.interval[0] || e.value > u.interval[1])) p.push(`${q}: point estimate outside its interval`);
    if (!Array.isArray(o.assumptions)) p.push(`${q}: assumptions list required (may be empty)`);
  }
  return p;
}

/**
 * Runs a model through an adapter (async function request → response) — only if approved — and validates the result.
 * Returns {status: 'no validated model' | 'rejected' | 'accepted', ...}. A deterministic model is run twice and must
 * return identical outputs.
 */
export async function runEngine(adapter, req, reg) {
  const rp = registryProblems(reg); if (rp.length) return {status: 'rejected', problems: rp};
  if (!reg.models.some(x => x.id === req.model?.id && x.version === req.model?.version)) return {status: 'no validated model', problems: [`${req.model?.id}@${req.model?.version} is not approved; no quantitative output is shown`]};
  let res; try { res = await adapter(structuredClone(req)); } catch (e) { return {status: 'rejected', problems: [`engine error: ${e.message}`]}; }
  const problems = responseProblems(req, res, reg); if (problems.length) return {status: 'rejected', problems};
  const outputHash = await sha256(canonical(res.outputs ?? []));
  if (res.reproducibility.deterministic) { const again = await adapter(structuredClone(req)); if (await sha256(canonical(again?.outputs ?? [])) !== outputHash) return {status: 'rejected', problems: ['deterministic model returned different outputs for the same request']}; }
  return {status: 'accepted', response: res, outputHash};
}
