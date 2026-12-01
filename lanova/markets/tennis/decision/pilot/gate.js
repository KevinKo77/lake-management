/**
 * Real-decision gate for the tennis pilot — FAIL CLOSED, and HELD for real player decisions.
 *
 * Implements the nine `integratedGateContract` cases of the GPT Work validation package (pr35-acceptance.json) over
 * EvidenceRef records (INTEGRATION.md "Data contracts"): {id, type, source, capturedAt, effectiveFrom, effectiveTo,
 * version, reviewer, rights, status}, status ∈ verified | pending | expired | disputed | unavailable.
 * Every mandatory fact must be present, verified, effective at the decision time and free of conflict; preferences
 * must be recognised values and the six-week interval inside the supported horizon. Any fault: no route, no score,
 * no recommendation, and the reason (with the evidence id or the missing type) is recorded.
 * Even with every fact verified, only ELIGIBILITY becomes visible to an authorised reviewer: recommendations stay
 * empty while no calibrated model is approved (approved-models.json) — hypothetical weights never unlock them.
 */
import {integrationInputErrors} from './engine.js';
import {registryProblems} from '../engine-interface.js';

export const GATE_VERSION = '1.0.0';
export const HOLD_REASON = 'Eligibility hold for real player decisions: no calibrated, approved quantitative model (decision/approved-models.json is empty); hypothetical pilot weights cannot produce real scores or recommendations';
export const EVIDENCE_STATUSES = Object.freeze(['verified', 'pending', 'expired', 'disputed', 'unavailable']);
/** Mandatory facts, keyed by the acceptance package's `missingOrInvalid` names. */
export const REQUIRED_EVIDENCE = Object.freeze({
  applicableRuleVersion: 'the effective ATP/ITF/Slam regulation version governing the events and the protected ranking',
  datedEntryAndWithdrawalEvidence: 'dated entry and withdrawal deadlines with their time zone, for every candidate event',
  reconciledProtectedUseLedger: 'the official protected-use transactions, reconciled with the remaining uses',
  officialProtectedWindow: 'the official protected-ranking window (effective dates, expiry and restrictions)',
  datedOfficialRanking: 'an official ranking snapshot effective at the decision time',
  applicableEventDebitRule: 'the debit rule of each event and draw route (when a use is charged or reversed)',
});
const CHECKS = ['unresolvedSourceConflict', 'recognizedPreferenceValues', 'supportedCalendarHorizon'];
export const GATE_CASES = Object.freeze([...Object.keys(REQUIRED_EVIDENCE), ...CHECKS]);
const ISO_TS = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2}))?$/;

function evidenceFault(type, e, asOf) {
  if (!e) return `${type}: missing (${REQUIRED_EVIDENCE[type]})`;
  if (!e.id || e.type !== type) return `${type}: evidence record without id or of another type`;
  if (!EVIDENCE_STATUSES.includes(e.status)) return `${type} [${e.id}]: unknown status ${e.status}`;
  if (e.status !== 'verified') return `${type} [${e.id}]: ${e.status}`;
  if (!e.source || !e.reviewer || !ISO_TS.test(e.capturedAt ?? '') || !ISO_TS.test(e.effectiveFrom ?? '')) return `${type} [${e.id}]: source, reviewer, capturedAt and effectiveFrom are required`;
  if (e.effectiveFrom > asOf) return `${type} [${e.id}]: not yet effective at ${asOf}`;
  if (e.effectiveTo && e.effectiveTo < asOf) return `${type} [${e.id}]: expired before ${asOf}`;
  if (e.capturedAt > asOf) return `${type} [${e.id}]: captured after the decision time (replay must use evidence available then)`;
  if (type === 'reconciledProtectedUseLedger' && (!Array.isArray(e.transactions) || !Number.isInteger(e.remaining) || e.granted - e.transactions.filter(t => t.kind === 'debit').length + e.transactions.filter(t => t.kind === 'reversal').length !== e.remaining)) return `${type} [${e.id}]: transactions do not reconcile with the remaining uses`;
  if (type === 'datedEntryAndWithdrawalEvidence' && (!Array.isArray(e.events) || !e.events.length || e.events.some(x => !x.timeZone || !ISO_TS.test(x.entryDeadline ?? '') || !ISO_TS.test(x.withdrawalDeadline ?? '')))) return `${type} [${e.id}]: each event needs entry and withdrawal deadlines with a time zone`;
  return null;
}

/**
 * input: {asOf (ISO timestamp, the decision time), evidence: {type: EvidenceRef}, conflicts: [{types, note}],
 *         preferences: {surface, region, tier}, start (window start)}; models: the approved-model registry.
 */
export function realDecisionGate(input, models) {
  const reasons = [], asOf = input?.asOf;
  if (!ISO_TS.test(asOf ?? '')) reasons.push('decision time (asOf) missing or invalid');
  for (const type of Object.keys(REQUIRED_EVIDENCE)) { const f = evidenceFault(type, input?.evidence?.[type], asOf ?? ''); if (f) reasons.push(f); }
  if (!Array.isArray(input?.conflicts)) reasons.push('unresolvedSourceConflict: the conflict register is missing');
  else for (const c of input.conflicts) reasons.push(`unresolvedSourceConflict: ${(c.types ?? []).join(', ')} — ${c.note ?? 'unresolved'}`);
  const pref = {surface: 'any', region: 'any', tier: 'any', ...(input?.preferences ?? {})};
  for (const e of integrationInputErrors({...pref, start: input?.start ?? null, expiry: null})) reasons.push(`${e.field === 'start' ? 'supportedCalendarHorizon' : 'recognizedPreferenceValues'}: ${e.error}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input?.start ?? '')) reasons.push('supportedCalendarHorizon: window start missing or invalid');
  const eligibilityVisible = reasons.length === 0;
  const approved = registryProblems(models).length === 0 && models.models.length > 0;
  const hold = [HOLD_REASON];
  return {gateVersion: GATE_VERSION, asOf: asOf ?? null, eligibilityVisible, actionable: false, recommendations: [], routes: eligibilityVisible ? 'visible to the authorised reviewer only' : [],
    reasons: eligibilityVisible ? (approved ? ['approved model present, but real recommendations also require the pilot sign-off (not implemented)'] : hold) : reasons};
}

/** Private intake: always six held rows with the missing-evidence reasons; never routes, scores or a strategy. */
export function intakeHold(input, models) {
  const g = realDecisionGate(input, models);
  return {...g, weeks: Array.from({length: 6}, (_, i) => ({week: i + 1, status: 'Held', alternatives: null, metrics: null}))};
}
