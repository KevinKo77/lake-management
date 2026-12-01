# LANOVA Markets · Tennis Decision Workspace — integration readiness V1

The tennis decision workspace is part of LANOVA Markets (`/lanova/markets/tennis/workspace/`). It is not a separate
application, brand or financial engine. It prepares the architecture to receive the decision engine that GPT Work is
developing (Tennis Decision Support Pilot V1). **LANOVA implements no probability, forecast, ranking projection or
optimisation formula.** Those arrive only as validated models, through the engine interface below.

## Components

| Module | Role |
|---|---|
| `contracts.js` | Versioned workspace contract `lanova-tennis-workspace-v1`, version `1.0.0`. Covers current and protected ranking, approval and remaining uses, regulations (versioned, verified or not), calendar with entry deadlines and cut-offs, ranking-point ledger, player budget and tournament expenses, travel and workload constraints, six-week scenarios, and decision history. Every input is a **Fact** `{value, kind, source, asOf, verified?, uncertainty?}`. A missing value is `null` with `missingReason`, never 0. |
| `eligibility.js` | Status per tournament × route: `eligible`, `ineligible`, `uncertain` or `blocked`. **Fail closed:** protected ranking stays *blocked* unless the regulation **and** the approval are verified, and the remaining uses (observed or verified), the validity and the eligible categories are known. A cut-off range gives *uncertain* when the rank falls inside it. `actionable` is true only for an eligible route on observed or verified inputs in a private workspace. |
| `ledger.js` | Points expiring in each of the six weeks, unknown expiries, reconciliation with the current points, and points per round under a **verified** points table. It deliberately gives **no projected total**: best-N and replacement rules belong to a validated model. |
| `finance-adapter.js` | **Reuses the LANOVA Finance engine** (`lanova/finance/engine`, finance-1.1, byte-for-byte copy). A scenario becomes a Finance plan made of the player's 12-month base budget plus each entered tournament's expenses in its month. The engine returns month-end cash, the lowest cash, headroom over the reserve and risk flags. Budget allocation is plain arithmetic. No prize money or income is assumed. |
| `planning.js` | Scenario evaluation and comparison: entry statuses, protected-ranking uses against those remaining, workload (tournaments, consecutive weeks, rest, country changes, unavailable weeks), cash and allocation, and the points ledger. A scenario is **actionable** only when everything holds. Otherwise the reasons are listed. A hypothetical workspace is never actionable. |
| `engine-interface.js` | Contract for GPT Work's validated models (see below). |
| `history.js` | Append-only, hash-chained decision records, each with the input and evaluation hashes, contract and regulation versions, and engine result. `reproduce` re-runs a record. |
| `approved-models.json` | Registry of models allowed to produce outputs. **Empty.** |
| `../workspace/` | The interface: player and rules, calendar and entries, scenario comparison and creation, budget and cash, points, quantitative engine, decisions (record, verify, save). |

## Privacy and reliability

- **Player data never enters the repository.**
  - A real player's workspace is `classification: "private"`. It is opened from a local file and read in the browser only, then saved back to the player's device.
  - Nothing is uploaded, stored (no local storage) or sent. The browser test checks that no request carries workspace data.
  - The CI gate `scripts/markets/tennis/check_tennis.mjs` fails if any tracked file holds a private workspace or a `"classification": "private"` marker.
- **Hypothetical demonstrations:**
  - `tests/fixtures/tennis/workspace-hypothetical.json` is generated and carries a notice containing `HYPOTHETICAL`.
  - The page shows it in a permanent banner, and it can never be actionable.
- **Restricted ATP data:** the gates of PR #34 are unchanged. A value from a source without verified rights can never be committed or published.
- **Unverified inputs prevent actionable results:** an unverified regulation, approval, remaining uses, cut-off or expiry is reported as blocked, uncertain or unverified.
- **Private server-side storage, if needed later:** it belongs in the private `lake-intelligence` repository. None is implemented here: the browser-only model needs no server, and no Railway change is involved.

## Quantitative engine interface `lanova-tennis-engine-interface-v1`

- **Request** (`buildRequest`)
  - Fields: `{interface, contractVersion, requestId, model{id, version}, regulations[id@version], inputs, inputHash, seed}`.
  - Inputs are the scenario's deterministic facts: rankings, protected ranking, ledger, entries with their eligibility, calendar entries. There is no free-text personal field.
  - The same inputs always give the same `inputHash`.
- **Response**
  - Fields: `{interface, requestId, model, regulations, status: ok | insufficient-data | out-of-scope, missing[{field, reason}], outputs[], reproducibility{seed, inputHash, deterministic}}`.
  - Output kinds: `entry-acceptance`, `round-reached`, `ranking-points`, `ranking-position`, `prize-money`, `expected-cost`.
  - Estimates: `probability`, `distribution` (support + probabilities summing to 1), `quantiles` or `point` (with unit).
  - **Every output carries its uncertainty** (interval and level, or `distribution`) and its assumptions.
- **Validation** (`responseProblems`): an answer is refused when any of these hold.
  - The model or version is not in `approved-models.json`.
  - The model was not validated for the request's regulation versions, or the regulation versions differ.
  - The request id, input hash or seed differ.
  - A probability is outside [0, 1], or a distribution does not sum to 1.
  - Quantiles are not monotone.
  - An output lacks its uncertainty.
  - An output kind was not declared for the model.
  - **An output concerns an entry that eligibility marked blocked or ineligible.**
  - Outputs come with a non-ok status, or `insufficient-data` comes without the list of missing fields.
- **Execution** (`runEngine`): the model is not called at all when it is not approved, and the page shows "no validated model". A deterministic model runs twice and must return identical outputs. The output hash is recorded in the decision history.
- **Adding a model:** a pull request adds its entry (specification, validation report, reviewer, regulation versions, output kinds) to `approved-models.json`, approved by an independent code owner. The pinned hash of the registry is in the tennis publication manifest.

## Not in scope (deliberately)

- Probabilities, forecasts, projections, optimisation, tennis quantitative research and provider evaluation: these are GPT Work's missions.
- Real player data, real protected-ranking parameters, and regulatory texts.
- Server storage, accounts, deployment and Railway.

## GPT Work pilot (demonstration only)

The pilot's method (models, reference calculator, acceptance package, integration layer) is kept in LANOVA's private
repository. This public workspace shows a frozen, fictional output snapshot (`../workspace/pilot-snapshot.json`,
schema `lanova-tennis-pilot-snapshot-v1`) and computes nothing for it. `scripts/check_proprietary.mjs` (CI) refuses any
private model code, reference calculator, acceptance package or source map in this repository.
