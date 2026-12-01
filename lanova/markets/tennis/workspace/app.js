/**
 * LANOVA Markets · Tennis — Decision Workspace (same product and shell as Markets).
 * PRIVACY: a player's workspace file is read in this browser only (File API). Nothing is uploaded, stored or sent;
 * the page makes no network request except loading its own code and, on request, the hypothetical demonstration.
 * Every figure comes from the decision modules (eligibility, ledger, LANOVA Finance engine through the adapter); this
 * file only displays them and edits scenarios. No probability, forecast or recommendation is computed here.
 */
import {validateWorkspace, windowWeeks, ROUTES, CONTRACT_VERSION, known} from '../decision/contracts.js';
import {calendarOptions} from '../decision/eligibility.js';
import {compareScenarios} from '../decision/planning.js';
import {expirySchedule, pointsAtStake} from '../decision/ledger.js';
import {appendDecision, verifyHistory} from '../decision/history.js';
import {ENGINE_INTERFACE, registryProblems} from '../decision/engine-interface.js';
import {evaluateWalkthrough, evaluateExplorer, allowedPreferences, Pilot, Walkthrough, CLASSIFICATION} from '../decision/pilot/engine.js';
import {intakeHold, REQUIRED_EVIDENCE, HOLD_REASON} from '../decision/pilot/gate.js';

const root = document.getElementById('ws'), banner = document.getElementById('ws-mode');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const S = {ws: null, models: null, view: 'overview', problems: []};
const money = v => (v === null || v === undefined ? '<span class="na">not computed</span>' : `${esc(S.ws.currency)} ${Math.round(v).toLocaleString('en-GB')}`);
const fact = f => (!f ? '<span class="na">missing</span>' : f.value === null ? `<span class="na">missing — ${esc(f.missingReason)}</span>` : `${esc(f.value)} <span class="small muted">(${esc(f.kind)}${f.uncertainty ? ` · range ${f.uncertainty.low}–${f.uncertainty.high}` : ''}${f.verified ? ' · verified' : ''})</span>`);
const st = s => `<span class="tag-n st-${esc(s)}" data-status="${esc(s)}">${esc(s)}</span>`;
const PILOT_TABS = [['walkthrough', 'Walkthrough'], ['explorer', 'Six-week explorer'], ['real', 'Real decision']];
const TABS = [['overview', 'Player & rules'], ['calendar', 'Calendar & entries'], ['scenarios', 'Scenarios'], ['budget', 'Budget & cash'], ['points', 'Points'], ['engine', 'Quantitative engine'], ['history', 'Decisions']];

function overview() {
  const ws = S.ws, pl = ws.player, pr = pl.protectedRanking;
  return `<section class="case-section"><header class="sec-head"><div><h2>Player and rules</h2><p class="muted">Workspace as of ${esc(ws.asOf)} · contract ${esc(ws.contractVersion)} · ${esc(ws.classification)}</p></div></header>
    <div class="table-wrap"><table data-player><tbody>
      <tr><td>Player reference</td><td class="mono">${esc(pl.ref)}${pl.displayName ? ` · ${esc(pl.displayName)}` : ''} (${esc(pl.tour)})</td></tr>
      <tr><td>Current rank</td><td>${fact(pl.currentRanking.rank)}</td></tr><tr><td>Ranking points</td><td>${fact(pl.currentRanking.points)}</td></tr>
      <tr><td>Protected ranking</td><td data-pr-status>${esc(pr.status)}${pr.status !== 'none' ? ` · rank ${fact(pr.rank)} · uses ${fact(pr.usesRemaining)} of ${fact(pr.usesTotal)} · valid until ${fact(pr.validUntil)}` : ''}</td></tr>
      ${pr.status !== 'none' ? `<tr><td>Approval</td><td data-pr-approval>${esc(pr.approval.reference)} · ${esc(pr.approval.approvedOn ?? '')} · ${pr.approval.verified ? st('verified') : st('unverified')}</td></tr>` : ''}
    </tbody></table></div>
    <h3>Regulations relied on</h3><div class="table-wrap"><table data-regulations><thead><tr><th>Regulation</th><th>Effective</th><th>Status</th></tr></thead><tbody>
      ${(ws.regulations ?? []).map(r => `<tr><td>${esc(r.title ?? r.id)} <span class="mono small">${esc(r.id)}@${esc(r.version)}</span><br><span class="small muted">${esc(r.source)}</span></td><td>${esc(r.effectiveFrom)}</td><td>${r.verified ? `${st('verified')} <span class="small">${esc(r.verifiedBy)} ${esc(r.verifiedOn)}</span>` : st('unverified')}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted">An unverified regulation or approval blocks every protected-ranking entry and every points table that depends on it: nothing actionable is derived from it.</p></section>`;
}

function calendar() {
  const {options, deadlines, weeks} = calendarOptions(S.ws);
  return `<section class="case-section"><header class="sec-head"><div><h2>Calendar and entry options</h2><p class="muted">Six weeks from ${esc(weeks[0].start)}. Status per route: eligible, ineligible, uncertain (projection, range or someone else's decision) or blocked (missing or unverified input).</p></div></header>
    ${weeks.map(w => { const ts = S.ws.calendar.filter(t => t.weekStart === w.start); return `<h3>Week ${w.week} · ${esc(w.start)}</h3>${ts.length ? `<div class="table-wrap"><table data-week="${w.week}"><thead><tr><th>Tournament</th>${ROUTES.map(r => `<th>${esc(r.replaceAll('-', ' '))}</th>`).join('')}</tr></thead><tbody>
      ${ts.map(t => `<tr data-tournament="${esc(t.id)}"><td>${esc(t.name)}<br><span class="small muted">${esc(t.category)} · ${esc(t.surface)} · ${esc(t.country)} · MD deadline ${esc(t.deadlines.mainDraw?.value ?? '?')} · MD cut-off ${fact(t.cutoffs.mainDraw)}</span></td>
        ${options[t.id].map(o => `<td data-route="${esc(o.route)}" title="${esc(o.reasons.join('\n'))}">${st(o.status)}${o.actionable ? ' <span class="small">actionable</span>' : ''}<details class="small"><summary>why</summary>${o.reasons.map(esc).join('<br>')}</details></td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No tournament in the calendar.</p>'}`; }).join('')}
    <h3>Entry deadlines</h3><ul class="small" data-deadlines>${deadlines.map(d => `<li>${esc(d.date)} — ${esc(d.tournament)} (${esc(d.kind)})${d.passed ? ' <b>passed</b>' : ''}</li>`).join('')}</ul></section>`;
}

function scenarios() {
  const c = compareScenarios(S.ws), weeks = windowWeeks(S.ws);
  if (c.status !== 'compared') return `<p class="notice warn" role="alert">Invalid workspace: ${c.problems.map(esc).join('; ')}</p>`;
  const opt = (k, w) => `<select data-edit="${k}" aria-label="Week ${k + 1}"><option value="">rest</option>${S.ws.calendar.filter(t => t.weekStart === weeks[k].start).flatMap(t => ROUTES.map(r => `<option value="${esc(t.id)}|${r}" ${w.tournament === t.id && w.route === r ? 'selected' : ''}>${esc(t.name)} · ${esc(r)}</option>`)).join('')}</select>`;
  const draft = S.draft ?? S.ws.scenarios[0];
  return `<section class="case-section"><header class="sec-head"><div><h2>Scenario comparison</h2><p class="muted">Same inputs and as-of date for every scenario. Spending and cash come from the LANOVA Finance engine; nothing is forecast.</p></div></header>
    <div class="table-wrap"><table data-compare><thead><tr><th>Measure</th>${c.scenarios.map(s => `<th>${esc(s.label)}</th>`).join('')}</tr></thead><tbody>
      ${[['Tournaments', s => s.tournaments], ['Rest weeks', s => s.rest], ['Protected-ranking uses', s => s.protectedRankingUsed], ['Entries eligible', s => s.eligible], ['Entries uncertain', s => s.uncertain], ['Entries blocked or ineligible', s => s.blocked],
        ['Tournament spending', s => money(s.spend)], ['Lowest month-end cash', s => money(s.lowestCash)], ['Headroom over reserve', s => money(s.headroom)], ['Constraint violations', s => s.constraintViolations],
        ['Actionable', s => (s.actionable ? st('actionable') : st('not-actionable'))]].map(([l, f]) => `<tr><td>${l}</td>${c.scenarios.map(s => `<td class="n">${f(s)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    ${c.scenarios.map(s => `<details data-reasons="${esc(s.id)}"><summary>${esc(s.label)}: ${s.actionable ? 'actionable' : `${s.reasons.length} reason(s) it is not actionable`}</summary><ul class="small">${s.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>`).join('')}
    <h3>Create a scenario</h3><p class="small muted">Start from ${esc(draft.label)}; choose a tournament and route (or rest) for each week.</p>
    <form class="mk-filters" data-new onsubmit="return false"><label>Name<input id="sname" value="${esc(S.draftName ?? 'My scenario')}" maxlength="60"></label>${draft.weeks.map((w, k) => `<label>Week ${k + 1}${opt(k, w)}</label>`).join('')}<button class="btn btn-ghost small" type="button" data-add>Add scenario</button></form></section>`;
}

function budget() {
  const c = compareScenarios(S.ws); if (c.status !== 'compared') return '';
  return `<section class="case-section"><header class="sec-head"><div><h2>Budget allocation and cash reserve</h2><p class="muted">Opening cash ${money(S.ws.budget.openingCash.value)} · minimum reserve ${money(S.ws.budget.minimumReserve.value)} · base budget from ${esc(S.ws.budget.startMonth)} (12 months, LANOVA Finance format). Only incomes entered in the base budget count: no prize money is assumed.</p></div></header>
    ${c.evaluations.map(e => `<h3>${esc(e.label)}</h3>${e.cash.status !== 'computed' ? `<p class="notice warn" data-cash="${esc(e.scenario)}">Not computed: ${e.cash.problems.map(esc).join('; ')}</p>` : `
      <div class="table-wrap"><table data-allocation="${esc(e.scenario)}"><thead><tr><th>Category</th><th class="n">Allocated</th><th class="n">Scenario spending</th><th class="n">Remaining</th></tr></thead><tbody>
      ${e.cash.allocation.map(a => `<tr><td>${esc(a.category)}</td><td class="n">${money(a.allocated)}</td><td class="n">${money(a.spent)}</td><td class="n">${a.over ? `<b>${money(a.remaining)}</b>` : money(a.remaining)}</td></tr>`).join('')}${e.cash.unallocated.map(u => `<tr><td>${esc(u)}</td><td class="n"><span class="na">no allocation</span></td><td class="n">${money(e.cash.spend[u])}</td><td></td></tr>`).join('')}</tbody></table></div>
      <p data-cash="${esc(e.scenario)}">Lowest month-end cash <b>${money(e.cash.lowestCash)}</b> · headroom over the reserve <b>${money(e.cash.headroom)}</b>${e.cash.reserveBreached ? ' · <b>reserve breached</b>' : ''} <span class="small muted">(${esc(e.cash.engine)})</span></p>
      <ul class="small">${e.cash.risks.map(r => `<li>${esc(r.severity)}: ${esc(r.message)}</li>`).join('')}</ul><p class="small muted">${esc(e.cash.monthEndNotice)}</p>`}`).join('')}</section>`;
}

function points() {
  const x = expirySchedule(S.ws);
  return `<section class="case-section"><header class="sec-head"><div><h2>Ranking points: expiration ledger</h2><p class="muted">${esc(x.note)}</p></div></header>
    <p data-ledger>Ledger ${x.ledgerPoints} points · current ${fact(x.currentPoints)} · ${x.reconciles === null ? 'cannot reconcile' : x.reconciles ? 'reconciles' : '<b>does not reconcile with the current points</b>'}</p>
    <div class="table-wrap"><table data-expiry><thead><tr><th>Week</th><th class="n">Points dropping</th><th class="n">Cumulative</th><th>Results</th></tr></thead><tbody>
      ${x.weeks.map(w => `<tr><td>${w.week} · ${esc(w.start)}</td><td class="n">${w.points}</td><td class="n">${w.cumulativeDropping}</td><td class="small">${w.entries.map(e => `${esc(e.event)} (${e.points}${e.firm ? '' : ', unverified'})`).join('; ') || '—'}</td></tr>`).join('')}</tbody></table></div>
    ${x.unknownExpiry.length ? `<p class="small">Expiry unknown: ${x.unknownExpiry.map(u => `${esc(u.event)} (${u.points}) — ${esc(u.reason)}`).join('; ')}</p>` : ''}
    <h3>Points at stake per round</h3><div class="table-wrap"><table data-stake><tbody>${S.ws.calendar.map(t => { const p = pointsAtStake(S.ws, t); return `<tr><td>${esc(t.name)}</td><td>${st(p.status)} <span class="small">${p.rounds ? Object.entries(p.rounds).map(([r, n]) => `${esc(r)} ${n}`).join(' · ') : esc(p.reason)}${p.status === 'blocked' ? ` — ${esc(p.reason)}` : ''}</span></td></tr>`; }).join('')}</tbody></table></div>
    <p class="small muted">Ranking-point projections appear only from a validated model (see Quantitative engine).</p></section>`;
}

function engine() {
  const rp = registryProblems(S.models);
  return `<section class="case-section"><header class="sec-head"><div><h2>Quantitative engine</h2><p class="muted">Interface ${esc(ENGINE_INTERFACE)} · workspace contract ${esc(CONTRACT_VERSION)}</p></div></header>
    <p data-engine-status>${rp.length ? st('blocked') + ` ${rp.map(esc).join('; ')}` : S.models.models.length ? `${S.models.models.length} approved model(s)` : `${st('no-validated-model')} No quantitative model has a reviewed specification and validation report yet. Entry probabilities, round reach, ranking-point and prize-money projections are therefore not shown.`}</p>
    <p class="small">When a model is approved, the workspace sends it a reproducible request (canonical inputs, SHA-256, seed, regulation versions) and shows only outputs that pass validation: approved model and version, matching regulations, probabilities in [0, 1], distributions summing to 1, an uncertainty interval for every output, no output for a blocked or ineligible entry.</p></section>`;
}

function history() {
  const ws = S.ws;
  return `<section class="case-section"><header class="sec-head"><div><h2>Decision history</h2><p class="muted">Append-only and hash-chained. Each record keeps the hashes of the inputs and of the evaluation, the contract and regulation versions, and whether the chosen scenario was actionable.</p></div></header>
    <p data-chain>${S.chain === undefined ? 'Checking…' : S.chain.length ? `<b>Chain broken:</b> ${S.chain.map(esc).join('; ')}` : `${ws.history.length} record(s), chain intact.`}</p>
    <div class="table-wrap"><table data-history><thead><tr><th>#</th><th>Date</th><th>Scenario</th><th>Decision</th><th>Actionable then</th><th>Hash</th></tr></thead><tbody>
      ${ws.history.map(r => `<tr><td>${r.seq}</td><td>${esc(r.decidedOn)}</td><td>${esc(r.scenario)}</td><td>${esc(r.decision)}</td><td>${r.actionableAtDecision ? 'yes' : 'no'}</td><td class="mono small">${esc(r.hash.slice(0, 12))}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No decision recorded.</td></tr>'}</tbody></table></div>
    <form class="mk-filters" data-decide onsubmit="return false"><label>Scenario<select id="dsc">${ws.scenarios.map(s => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('')}</select></label>
      <label>Decision<input id="dtext" maxlength="200" placeholder="What was decided"></label><label>By<input id="dby" maxlength="60" placeholder="Name or role"></label><button class="btn btn-ghost small" type="button" data-record>Record</button></form>
    <p><button class="btn btn-ghost small" type="button" data-export>Save workspace file (with history)</button> <span class="small muted">Saved to your device only.</span></p></section>`;
}

const VIEWS = {overview, calendar, scenarios, budget, points, engine, history};

/* ------------------------------------------------------------------ GPT Work pilot (fictional), integrated */
const usd = v => `$${Math.round(v).toLocaleString('en-GB')}`;
const cls = k => `<span class="tag-n cls-${esc(k)}" data-class="${esc(k)}" title="${esc(CLASSIFICATION[k])}">${esc(k.replaceAll('-', ' '))}</span>`;
const legend = () => `<details class="small"><summary>What each label means</summary><ul>${Object.entries(CLASSIFICATION).map(([k, v]) => `<li>${cls(k)} ${esc(v)}</li>`).join('')}</ul></details>`;
function walkthrough() {
  const w = evaluateWalkthrough(S.reserve), step = s => `${esc(s.ref)}: ${esc(s.outcome)}${s.outcome === 'held' ? ' (cash check failed)' : ''}`;
  const card = (id, p) => `<article class="mk-card" data-plan="${id}"><h3>${esc(p.label)}</h3>
    ${id === 'early' ? '<p class="small">Enter the early away event now with the one protected entry; skip the later event.</p>' : '<p class="small">Play the local event (ordinary entry); attempt the later away event with the protected entry only if cash allows.</p>'}
    <div class="mk-kpis"><div><span>Lowest cash at the check</span><b data-low>${usd(p.lowestCashAtCheck)}</b></div><div><span>Reserve</span><b>${p.lowestCashAtCheck >= S.reserve ? 'kept' : 'crossed'}</b></div>
      <div><span>Expected closing cash</span><b data-cash>${usd(p.expected.closingCash)}</b></div><div><span>Expected points</span><b data-points>${p.expected.points.toFixed(1)}</b></div></div>
    <p class="small muted">${id === 'early' && p.expected.expense === 0 ? 'Held: committing the entry would take cash below the reserve before any prize could settle.' : id === 'preserve' ? `Late attempt on ${(p.lateAttempt * 100).toFixed(0)}% of path weight (only after a deeper local run).` : ''}</p></article>`;
  return `<section class="case-section" data-walkthrough><header class="sec-head"><div><span class="kind est">Hypothetical</span><h2>One decision, six weeks</h2>
      <p class="muted">Fictional player with $${Walkthrough.startingCash.toLocaleString('en-GB')} and one protected entry. Use it now, or preserve it for a later event? Costs are paid before prizes settle; cash is checked before each commitment.</p></div></header>
    <form class="mk-filters" onsubmit="return false"><fieldset class="small"><legend>Minimum cash reserve</legend>${[Walkthrough.baseReserve, Walkthrough.tighterReserve].map(r => `<label><input type="radio" name="reserve" value="${r}" ${r === S.reserve ? 'checked' : ''} data-reserve> ${usd(r)}</label>`).join(' ')}</fieldset></form>
    <div class="mk-grid">${card('early', w.plans.early)}${card('preserve', w.plans.preserve)}</div>
    <details data-breakdown><summary>Breakdown: weights, prize, cost and cash per path</summary>
      ${['early', 'preserve'].map(k => `<h4>${esc(w.plans[k].label)}</h4><div class="table-wrap"><table data-paths="${k}"><thead><tr><th>Path</th><th class="n">Weight</th><th class="n">Points</th><th class="n">Gross prize</th><th class="n">Cost</th><th class="n">Uses</th><th class="n">Closing cash</th><th class="n">Low at check</th><th class="n">Month-end low</th><th class="n">If prizes slipped</th></tr></thead><tbody>
        ${w.plans[k].paths.map(p => `<tr><td class="small">${p.steps.map(step).join(' → ')}</td><td class="n">${(p.weight * 100).toFixed(0)}%</td><td class="n">${p.points}</td><td class="n">${usd(p.prize)}</td><td class="n">${usd(p.expense)}</td><td class="n">${p.uses}</td><td class="n">${usd(p.finance.closingCash)}</td><td class="n">${usd(p.weeklyLowBeforePayout)}</td><td class="n">${usd(p.finance.lowestMonthEndCash)}</td><td class="n">${usd(p.finance.prudentIntraMonthBound)}</td></tr>`).join('')}
        <tr><td><b>Weighted</b></td><td class="n">100%</td><td class="n">${w.plans[k].expected.points.toFixed(1)}</td><td class="n">${usd(w.plans[k].expected.prize)}</td><td class="n">${usd(w.plans[k].expected.expense)}</td><td class="n">${w.plans[k].expected.uses.toFixed(2)}</td><td class="n">${usd(w.plans[k].expected.closingCash)}</td><td></td><td></td><td></td></tr></tbody></table></div>`).join('')}
      <p class="small">Closing cash, month-end low and the prudent bound come from the LANOVA Finance engine (${esc(w.plans.early.paths[0].finance.engine)}); "low at check" is the pilot's weekly check before a payout. "If prizes slipped" is the Finance engine's prudent intra-month bound: had the local prize not settled before the later commitment, cash would fall below the reserve — the late attempt would then be blocked.</p>
      <p class="small">Classes: weights and events ${cls(w.classification.weightsAndEvents)} · ledger and expectations ${cls(w.classification.ledgerAndExpectations)} · real decision ${cls(w.classification.realDecision)}. Expected uses are averages over paths, not uses that can be spent.</p></details>
    ${legend()}</section>`;
}
function explorer() {
  const p = S.ex, r = evaluateExplorer(p), allowed = allowedPreferences();
  const sel = k => `<label>${k}<select data-ex="${k}">${allowed[k].map(v => `<option ${v === p[k] ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  const form = `<form class="mk-filters" onsubmit="return false">${sel('surface')}${sel('region')}${sel('tier')}<label>Reserve (USD)<input type="number" data-ex="reserve" value="${p.reserve}" min="0" step="100"></label></form>`;
  if (!r.result) return `<section class="case-section" data-explorer><h2>Six-week explorer</h2>${form}<p class="notice warn" role="alert" data-ex-error>Input refused: ${esc((r.errors ?? []).map(e => `${e.field}: ${e.error}`).concat((r.bad ?? []).filter(b => !(r.errors ?? []).some(e => e.field === b))).join('; '))}</p></section>`;
  const rows = Object.entries(r.result).flatMap(([pol, v]) => ['base', 'stress', 'favorable'].map(sc => ({pol, label: v.label, sc, s: v[sc].summary})));
  return `<section class="case-section" data-explorer><header class="sec-head"><div><span class="kind est">Hypothetical</span><h2>Six-week explorer</h2><p class="muted">Fictional twelve-event calendar, fictional player (ranking ${p.ranking}, protected rank ${p.protectedRank}, ${p.uses} uses, budget ${usd(p.budget)}). Early, preserved and hybrid use of the protected ranking under base, stress and favourable assumptions.</p></div></header>
    ${form}
    <div class="table-wrap"><table data-explorer-table><thead><tr><th>Policy</th><th>Scenario</th><th class="n">Points</th><th class="n">Gross prize</th><th class="n">Expenses</th><th class="n">Cash</th><th class="n">Cash P10–P90</th><th class="n">Uses</th><th class="n">Reserve-breach weight</th></tr></thead><tbody>
      ${rows.map(x => `<tr data-row="${x.pol}-${x.sc}"><td>${esc(x.label)}</td><td>${esc(x.sc)}</td><td class="n">${x.s.points.toFixed(1)}</td><td class="n">${usd(x.s.prize)}</td><td class="n">${usd(x.s.expense)}</td><td class="n">${usd(x.s.cash)}</td><td class="n">${usd(x.s.cashP10)}–${usd(x.s.cashP90)}</td><td class="n">${x.s.uses.toFixed(2)}</td><td class="n">${(x.s.reserveBreach * 100).toFixed(1)}%</td></tr>`).join('')}</tbody></table></div>
    <p class="small">Admission and deeper-run figures ${cls('uncalibrated-model')}; weights, events and debit rules ${cls('hypothetical-assumption')}; sums, quantiles and cash identity ${cls('deterministic-calculation')}. Choices are path-weighted attempts, not admission frequencies. The stress scenario can cross the reserve because plans are checked against base costs.</p>${legend()}</section>`;
}
function real() {
  const h = intakeHold({}, S.models);
  return `<section class="case-section" data-real><header class="sec-head"><div><span class="kind obs">Held</span><h2>Real decision: held</h2><p class="muted">A real player's decision stays on hold. No route, score or recommendation is produced until every fact below is verified and a calibrated model is approved.</p></div></header>
    <div class="table-wrap"><table data-held><thead><tr><th>Week</th><th>Status</th></tr></thead><tbody>${h.weeks.map(w => `<tr><td>${w.week}</td><td>${st('blocked')} Held</td></tr>`).join('')}</tbody></table></div>
    <h3>Evidence required</h3><ul class="small" data-required>${Object.entries(REQUIRED_EVIDENCE).map(([k, v]) => `<li><span class="mono">${esc(k)}</span> — ${esc(v)}</li>`).join('')}<li>no unresolved source conflict · recognised preference values · a six-week interval within the supported horizon</li></ul>
    <p class="small">Even then, only eligibility becomes visible to an authorised reviewer. ${esc(HOLD_REASON)}.</p>
    <details class="small"><summary>Why this intake is held now (${h.reasons.length})</summary><ul>${h.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details></section>`;
}
const PILOT_VIEWS = {walkthrough, explorer, real};
function openPilot(view = 'walkthrough') {
  S.pilot = true; S.ws = null; S.view = view; S.reserve ??= Walkthrough.baseReserve; S.ex ??= {...Pilot.demo};
  banner.hidden = false; banner.dataset.classification = 'hypothetical';
  banner.textContent = 'HYPOTHETICAL DEMONSTRATION — fictional player, events, weights and protected-use rules. Not a forecast and not advice.';
  setTabs(PILOT_TABS); render();
}
function setTabs(list) { const n = document.getElementById('ws-tabs'); n.innerHTML = list.map(([id, l]) => `<a href="#${id}" data-wtab="${id}">${l}</a>`).join(''); n.hidden = false; }
function render() {
  document.querySelectorAll('[data-wtab]').forEach(a => { if (a.dataset.wtab === S.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  root.innerHTML = S.pilot ? PILOT_VIEWS[S.view]() : !S.ws ? start() : VIEWS[S.view]();
  if (S.ws && S.view === 'history' && S.chain === undefined) verifyHistory(S.ws).then(p => { S.chain = p; if (S.view === 'history') render(); });
}
function start() {
  return `<section class="case-section" data-start><h2>Open a workspace</h2>
    <p>Choose a player's workspace file (<span class="mono">lanova-tennis-workspace-v1</span>). <b>It is read in this browser only: nothing is uploaded, stored or sent.</b></p>
    <p><label class="btn btn-ghost small">Open a private workspace file<input type="file" id="file" accept="application/json,.json" hidden></label>
      <button class="btn btn-ghost small" type="button" data-demo>Open the hypothetical demonstration</button></p>
    <p><button class="btn btn-ghost small" type="button" data-open-walkthrough>Five-minute walkthrough (fictional)</button> <span class="small muted">One protected-ranking decision, cash checked with the LANOVA Finance engine.</span></p>
    ${S.problems.length ? `<p class="notice warn" role="alert" data-load-error>Workspace refused: ${S.problems.slice(0, 6).map(esc).join('; ')}</p>` : ''}</section>`;
}
function load(ws) {
  const p = validateWorkspace(ws); S.problems = p; S.chain = undefined;
  if (p.length) { S.ws = null; render(); return; }
  S.pilot = false; S.ws = ws; S.draft = structuredClone(ws.scenarios[0]); S.view = 'overview';
  banner.hidden = false; banner.dataset.classification = ws.classification;
  banner.textContent = ws.classification === 'hypothetical' ? ws.notice : 'PRIVATE workspace — held in this browser tab only. Close the tab to discard it; save it to keep it.';
  setTabs(TABS); render();
}
root.addEventListener('change', async e => {
  if (e.target.id === 'file' && e.target.files[0]) { try { load(JSON.parse(await e.target.files[0].text())); } catch (err) { S.problems = [`not a readable JSON file (${err.message})`]; render(); } }
  if (e.target.matches('[data-edit]')) { const k = Number(e.target.dataset.edit), [t, r] = e.target.value ? e.target.value.split('|') : [null, null]; S.draft.weeks[k] = {week: k + 1, tournament: t, route: r}; }
  if (e.target.id === 'sname') S.draftName = e.target.value;
  if (e.target.matches('[data-reserve]')) { S.reserve = Number(e.target.value); render(); }
  if (e.target.matches('[data-ex]')) { const k = e.target.dataset.ex; S.ex = {...S.ex, [k]: k === 'reserve' ? Number(e.target.value) : e.target.value}; render(); }
});
root.addEventListener('click', async e => {
  if (e.target.closest('[data-open-walkthrough]')) { openPilot(); return; }
  if (e.target.closest('[data-demo]')) { const r = await fetch('../../../../tests/fixtures/tennis/workspace-hypothetical.json', {cache: 'no-cache'}); load(await r.json()); }
  if (e.target.closest('[data-add]')) {
    const ids = new Set(S.ws.scenarios.map(s => s.id)); let n = S.ws.scenarios.length + 1; while (ids.has(`s-${n}`)) n++;
    const next = {...S.ws, scenarios: [...S.ws.scenarios, {id: `s-${n}`, label: (document.getElementById('sname').value || `Scenario ${n}`).slice(0, 60), weeks: structuredClone(S.draft.weeks)}]};
    const p = validateWorkspace(next); if (p.length) { alert(`Scenario refused: ${p.join('; ')}`); return; }
    S.ws = next; render();
  }
  if (e.target.closest('[data-record]')) {
    try { S.ws = await appendDecision(S.ws, {scenario: document.getElementById('dsc').value, decision: document.getElementById('dtext').value.trim(), decidedBy: document.getElementById('dby').value.trim(), decidedOn: new Date().toISOString().slice(0, 10)}); S.chain = undefined; render(); }
    catch (err) { alert(`Not recorded: ${err.message}`); }
  }
  if (e.target.closest('[data-export]')) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S.ws, null, 1)], {type: 'application/json'}));
    a.download = `tennis-workspace-${S.ws.player.ref}-${S.ws.classification}.json`; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }
});
document.getElementById('ws-tabs').addEventListener('click', e => { const a = e.target.closest('[data-wtab]'); if (!a || !(S.ws || S.pilot)) return; e.preventDefault(); S.view = a.dataset.wtab; render(); });
fetch('../decision/approved-models.json', {cache: 'no-cache'}).then(r => r.json()).then(m => { S.models = m; render(); const q = new URLSearchParams(location.search); if (q.get('walkthrough') === '1') openPilot(); else if (q.get('demo') === '1') root.querySelector('[data-demo]')?.click(); })
  .catch(err => { root.innerHTML = `<p class="notice warn" role="alert">Workspace could not start (${esc(err.message)}).</p>`; });
