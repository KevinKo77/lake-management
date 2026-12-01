# GPT Work tennis decision pilot — consolidation into the PR #35 decision workspace

**Source:** private handover `KevinKo77/lake-intelligence`, branch `handover/tennis-decision-pilot-v1`, commit
`4f993f940d1cda53acdd43f4e0b3ab4280f7576a`, folder `handover/tennis-decision-pilot-v1/` (16 files).

- **SHA-256 manifest:** checked, all OK.
- **The package's own checks, re-run:** `verify.cjs` passes, and `validation/pr35-check.cjs` passes 22/22.
- **Reference calculator:** `validation/pr35_reference.py` regenerates the same values. Only the line endings differ (CRLF in the handover, LF regenerated).

## What was integrated, and where

| Handover material | In PR #35 | How |
|---|---|---|
| `model.js` (six-week explorer, early/preserve/hybrid policies, base/stress/favourable) | `vendor/model.js` | **Byte for byte**: SHA-256 `ce3f3e8d…` = the validation report's fingerprint |
| `walkthrough.js` (two-event teaching fixture) | `vendor/walkthrough.js` | **Byte for byte**: SHA-256 `92b2dcdf…` |
| `validation/pr35-acceptance.json` (22 cases + 9 gate cases) | `tests/fixtures/tennis/pilot/` | **Byte for byte**: SHA-256 `1c25f673…` |
| `validation/pr35_reference.py` (exact rational reference) | `scripts/markets/tennis/pilot/` | **Byte for byte**: it regenerates the cases in CI |
| Gate contract, EvidenceRef, release controls (INTEGRATION.md) | `gate.js` | Implemented: nine faults, positive control, held intake |
| Validation findings (PR35-VALIDATION.md) | `engine.js` | Both input-validation gaps closed (below) |
| Usability review (USABILITY.md) | workspace `Walkthrough` view | One fictional choice and one sensitivity control (reserve) first. The breakdown is optional. The explorer is on demand. The fictional context is permanent. |
| `DISCOVERY.md`, `index.html`, `pilot.js`, `pilot.css` | **not copied** | The call script and commercial hypotheses are confidential business information and stay private. The prototype UI is replaced by the workspace views. |

Hashes are pinned in `MANIFEST.json` and checked by `tests/tennis-pilot.test.mjs` and by the tennis publication manifest.

## Findings before implementation

### Mathematical

- **M1. Expected uses are not spendable uses.** Expected uses are path-weighted averages (for example 0.32 under *preserve*), not uses that can be spent. The UI says so and puts them in the optional breakdown, following USABILITY.md.
- **M2. The explorer stress path can cross the reserve.** The explorer checks a commitment against **base** costs (`guardScenario = base`), while the stress path pays 1.25× costs. The stress path can therefore breach the reserve, as the package documents. The displayed breach share is a model weight, not a risk estimate.
- **M3. Choice counts are attempts.** The explorer's per-week choices are path-weighted **attempts**, not admission frequencies. They are labelled "attempts".
- **M4. Discrete quantiles.** P10 and P90 are discrete path quantiles with a 1e-10 mass tolerance, not interpolated. This is accepted as specified.
- **M5. Line endings only.** The reference JSON regenerated on Linux differs from the handover only by its line endings. The tests compare values, not bytes.

### Regulatory

- **R1. The protected-use mechanics are fixture rules, not regulation:**
  - a debit on admission, and none on a decline;
  - the protection window enforced through the end of the event week;
  - one event per week;
  - no reversal on withdrawal.

  No 2027 rule is validated. The gate requires the applicable regulation version and the event debit rule as verified evidence.
- **R2. The admission proxy is not calibrated.** The proxy `clamp(0.57 + 0.32 × (cutoff − rank) / cutoff)`, the deeper-run share and the prize and cost multipliers are uncalibrated. They are classified `uncalibrated-model` and are never in `approved-models.json`.
- **R3. The protected rank faces the same cut-off as an ordinary entry.** In the pilot, the protected rank is compared with the same cut-off as the ordinary rank. Real protected-entry acceptance has its own rules. The real-decision gate blocks it until those rules are verified.

### Architectural

- **A1. The Finance engine sees months; the pilot checks weeks.** The LANOVA Finance engine (finance-1.1) is monthly, while the pilot checks cash weekly, before each payout. Writing a weekly engine would create a second financial engine, which is forbidden. Instead:
  - every walkthrough path ledger runs through the Finance engine, which gives the closing cash, the month-end balances and the prudent intra-month bound;
  - the pilot's weekly "low at check" is kept as the timing rule.

  Both are shown. The prudent bound reproduces the package's own warning: if the local prize had not settled before the later commitment, cash would be $1,000, below either reserve. The walkthrough has no dates; for the Finance mapping only, week 1 is placed on 2027-01-04 (stated in `engine.js`).
- **A2. The explorer keeps its branch records internal.** The explorer exposes aggregates only, not atomic branch records (a finding of the validation report). Its own cash identity, start + prize − expense − pending = cash, is asserted. Branch traces for reviewers need a change to `model.js` and stay open.
- **A3. Module format.** The vendored files are UMD (CommonJS or browser global). They are imported unchanged from the ES-module workspace.
- **A4. Two vocabularies for evidence.** The pilot's `EvidenceRef` status set (verified, pending, expired, disputed, unavailable) is implemented in `gate.js`. The PR #35 workspace Facts use `kind` + `verified`. Both are kept, and the gate is the stricter of the two for real decisions.

### Data quality and validation

- **D1. Unknown preference values (validation gap 1).** An unknown value for surface, region or category silently excluded every event and gave a zero-point result. **Fixed:** it is now a field error listing the allowed values.
- **D2. Out-of-range horizon (validation gap 2).** A start of 9999-12-30 produced an invalid six-week horizon with projections. **Fixed:** the whole derived interval, and the protected expiry, must lie within 2000-01-01 → 2099-12-31.
- **D3. Currencies.** The walkthrough is in USD and the hypothetical PR #35 workspace in EUR. They are separate fixtures and are never mixed.

## Classifications (shown in the UI)

| Class | Meaning |
|---|---|
| `deterministic-calculation` | Exact path weights, sums, quantiles, cash ledger (LANOVA Finance engine) and reserve checks on the stated inputs |
| `hypothetical-assumption` | Fictional events, weights, costs, prizes, settlement and protected-use mechanics |
| `uncalibrated-model` | Admission, deeper-run, prize and expense figures: no calibration, never a forecast for a real player |
| `blocked-pending-evidence` | Real eligibility, debit, deadlines and feasibility |

## Real decisions: held

`gate.js` holds a real decision whenever any of the nine gate faults is present:

- missing or unverified regulation version;
- dated entry and withdrawal evidence with time zones;
- reconciled protected-use ledger;
- official protected window;
- dated official ranking;
- event debit rule;
- unresolved source conflict;
- unknown preference value;
- unsupported horizon.

Evidence must also be verified, effective at the decision time and captured before it.

**With everything verified, only eligibility becomes visible to an authorised reviewer.** Recommendations stay empty while no calibrated model is approved. The private intake always returns six held rows.

## Tests (`tests/tennis-pilot.test.mjs`, `tests/tennis-workspace-e2e.mjs`)

- **Reference cases:** the 22 cases run against the **integrated** engine, with walkthrough cash through the Finance engine, plus a regeneration of the cases by the Python reference.
- **Fixes:** both validation fixes are tested, against the documented probes.
- **Finance reconciliation:** every path's closing cash, and the expected cash of $3,900 and $4,256.
- **Gate:** the nine gate cases, one fault at a time, the positive control, the statuses and the replay timestamp.
- **Intake and registry:** the held intake, and the empty registry.
- **Browser (desktop and iPhone 13):** walkthrough figures at both reserves, the explorer table, refused input, and the held real decision.
