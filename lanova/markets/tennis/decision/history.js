/**
 * Decision history — append-only, hash-chained, reproducible.
 * Each record keeps what was decided and the exact basis: workspace inputs hash (history excluded), the evaluation of
 * every scenario at that moment (hash), the contract version, the regulation versions, and the engine result if any
 * (model id/version and output hash). `reproduce` re-evaluates the recorded inputs and must find the same hash.
 * Records live inside the workspace file (private: on the player's device); nothing is sent anywhere.
 */
import {CONTRACT_VERSION} from './contracts.js';
import {compareScenarios} from './planning.js';
import {canonical, sha256} from './hash.js';

const inputsOf = ws => { const {history, ...rest} = ws; return rest; };

export async function appendDecision(ws, {scenario, decision, decidedBy, decidedOn, engine = null}) {
  if (!ws.scenarios.some(s => s.id === scenario)) throw new Error(`unknown scenario ${scenario}`);
  if (!decision || !decidedBy || !/^\d{4}-\d{2}-\d{2}$/.test(decidedOn ?? '')) throw new Error('decision, decidedBy and decidedOn (ISO date) are required');
  const cmp = compareScenarios(ws); if (cmp.status !== 'compared') throw new Error('the workspace is invalid: nothing can be recorded');
  const chosen = cmp.scenarios.find(s => s.id === scenario);
  const prev = ws.history.at(-1)?.hash ?? null;
  const body = {seq: ws.history.length + 1, decidedOn, decidedBy, scenario, decision, classification: ws.classification, contractVersion: CONTRACT_VERSION,
    regulations: (ws.regulations ?? []).map(r => ({ref: `${r.id}@${r.version}`, verified: r.verified})), actionableAtDecision: chosen.actionable, reasonsAtDecision: chosen.reasons,
    inputsHash: await sha256(canonical(inputsOf(ws))), evaluationHash: await sha256(canonical(cmp)), engine, prev};
  const record = {...body, hash: await sha256(canonical(body))};
  return {...ws, history: [...ws.history, record]};
}

/** Checks the chain and the record hashes. Returns problems ([] = intact). */
export async function verifyHistory(ws) {
  const p = []; let prev = null;
  for (const [i, r] of ws.history.entries()) {
    const {hash, ...body} = r;
    if (r.seq !== i + 1) p.push(`record ${i + 1}: sequence broken`);
    if (r.prev !== prev) p.push(`record ${r.seq}: chain broken (previous hash differs)`);
    if (await sha256(canonical(body)) !== hash) p.push(`record ${r.seq}: altered (hash differs)`);
    prev = hash;
  }
  return p;
}

/** Re-runs a record against a workspace snapshot: identical inputs must give the identical evaluation. */
export async function reproduce(record, snapshot) {
  const inputsHash = await sha256(canonical(inputsOf(snapshot)));
  if (inputsHash !== record.inputsHash) return {reproduced: false, reason: 'the inputs differ from those recorded'};
  const evaluationHash = await sha256(canonical(compareScenarios(snapshot)));
  return evaluationHash === record.evaluationHash ? {reproduced: true} : {reproduced: false, reason: 'same inputs, different evaluation (contract or engine version changed)'};
}
