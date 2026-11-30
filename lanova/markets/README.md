# LANOVA Markets V1 — implementation report

Public, read-only market intelligence for clubs and competitions, built into the LANOVA Sports site. It extends the platform and does not replace any product.

**Status:** development preview, **not approved for publication**. The page is `noindex` (not access control: see [PUBLICATION-AND-ACCESS.md](PUBLICATION-AND-ACCESS.md)) and has no navigation link yet. Draft PR, stacked on Player Intelligence (PR #31). P1 remediation of 30 Nov 2026: publication trust boundary, evidence for every value, Wikipedia provenance, financial schema.

## Football Coverage Expansion V1 (30 Nov 2026)
Serie A (20), EFL Championship (24) and Bundesliga (18) were added, bringing Markets to **124 clubs in six competitions**, 2012/13–2026/27. Details and gaps are in [COVERAGE.md](COVERAGE.md), which is generated from the data. Integration notes are in [INTEGRATION.md](INTEGRATION.md) §4.

- **Results:** the same pinned OpenFootballBase release. A second meeting of a home/away pair (Championship play-offs) is excluded from the league table.
- **Identities:** release title → Wikidata QID, checked against a committed Wikidata extract (CC0): football club, country, same Wikipedia page. Official names (P1448) and aliases also come from it.
- **Ranking rules:**
  - FIGC: same steps as RFEF, through `ranking.js`;
  - DFL: goal difference first, then head-to-head and away goals;
  - EFL: points, goal difference, goals scored.

  Ties that need lots or play-offs are shown as shared positions.
- **Points deductions:**
  - applied only from Wikipedia season revisions committed byte for byte and retrieved twice;
  - every applied deduction is re-extracted and re-verified by the checker;
  - other seasons say "not verified".
- **External check:** each complete season with a verified revision is compared with the published final table (position, W/D/L, goals).
- **Promotions and relegations:** derived from season membership. The direction is stated only where the covered leagues show it.
- **Squads:** not available (no rights-verified source).
- **Finances:** 62 more clubs on the same financial schema, every value null. Italian and German sources are registered as pending review. Acquisition is not done here (financial data mission).

## 1. Audit summary (30 November 2026)
| Asset | Where | Reused here |
|---|---|---|
| Spain registry (42 clubs), LaLiga 2026/27 results with official corrections, squads | `lake-management` `lanova/cases/spain-data/` (PR #30, merged) | Club identities and LaLiga 2026/27 table |
| OpenFootballBase-Data `data-1.24.6` (pinned; 91/91 hashes verified) | Spain V1 evidence | Results 2012/13–2026/27 for ENG-PL, ESP-LL, ESP-SD; club identities and infobox facts |
| RFEF ranking engine | `lanova/cases/ranking.js` | Spanish tables, unchanged |
| Fail-closed publication gate | PR #31 | Same principle for Markets: `check_markets.mjs` and the data-point contract |
| Data Hub design (`data_sources`, `source_snapshots`, `external_ids`, rights) | `lake-intelligence` branch `codex/lanova-data-hub-segunda-20261105` | Field model of the registry and of data points |
| Finance V1, Investment, Recruitment V3, multisport catalogue, accounts, Stripe, organisations | `lake-intelligence` production branch `launch/railway-990-20261110` (Railway) | **Not modified.** Integration is by contract only (section 5). |

**Findings:**
- No club financial statement exists in either repository; every financial figure there is a user hypothesis or explicitly fictional.
- The Premier League was not covered anywhere.
- LaLiga 2 results are incomplete: none for 2021–24 or 2026/27, and 2024/25 and 2025/26 are partial.

## 2. What V1 delivers
- **Overview:** coverage per competition, the current-season leaders as computed, financial coverage (0 of N clubs), source status and feed status.
- **Club directory:** 62 clubs of 2026/27 (20 Premier League, 20 LaLiga, 22 LaLiga 2), with search and a competition filter.
- **Club profile:**
  - identity (Wikidata, LANOVA id) and current position;
  - league-position history chart from 2012/13, with the history table;
  - financial profile with seven metrics, each "not available" with its reason and pending sources;
  - infobox facts with their source;
  - export of the club context as JSON.
- **Compare:** up to four clubs, with sporting measures, financial rows (unavailable) and an overlaid history chart.
- **History:** every table, 2012/13–2026/27, for the three competitions, with status (complete, incomplete source, in progress, unavailable), licence and provenance.
- **Feed:** the structure of the economic news and transaction feed, its admission rules, and zero items.
- **Sources:** the data-source registry with the rights status of every source.
- **Devices:** desktop and iPhone 13, with no horizontal scroll.

## 3. Data architecture (shared across sports)
| File | Content |
|---|---|
| `data/source-registry.json` | Each source with its licence, `rights.status` (`verified`, `pending-review`, `blocked`, `excluded`), permitted uses, evidence and review date |
| `data/competitions.json` | Competition definitions: sport, country, tier, clubs, matches per season, ranking rule, default currency, fiscal-year note. A new sport or league is added here. |
| `data/inputs/ofb-results-2012-2027.cc-by-sa.json` | Pinned input extracted from OpenFootballBase. Each row has the release `matchId` (record locator), its origin (`openfootball`, CC0, or `wikipedia`, CC BY-SA) and the release's `sourceRef`. LaLiga 2026/27 is not extracted (the approved Spain dataset is used). |
| `data/inputs/wikipedia-results-evidence.json` | For every Wikipedia-sourced result: page, revision id, timestamp, SHA-1 and wikitext SHA-256, matrix cell, agreement. Built by `scripts/markets/verify_wikipedia_results.py`. |
| `data/financial-metrics.json` | Normalised financial metrics dictionary (definitions, mapping from UK GAAP / IFRS / Spanish PGC captions, whitelisted formulas) |
| `publication-policy.json` | **The reviewed publication policy**: SHA-256 of every input, generator, checker and output; approved sources; approvers. Deny by default. |
| `data/clubs.cc-by-sa.json`, `standings.cc-by-sa.json`, `financials.json`, `feed.json`, `coverage.json` | Published outputs |
| `data/manifest.json` | SHA-256 of the inputs and outputs, written by the build (informative; the policy is the reference) |
| `schema.js` | The **data-point contract** `lanova-market-datapoint-v1` |
| `financial-schema.js` | Financial data points: legal reporting entity, consolidated/standalone scope, accounting standard and reported currency, structured period, normalised metric with the printed caption, exact document (type, version, date, URL or archive, SHA-256), restatement history, derived calculations checked by recomputation |

Each published data point carries:
- its **source** (registry id and exact reference);
- its **reporting period**;
- its **last update** (the date read, and the source's own date when known);
- its **unit**, plus **currency and accounting basis** for money;
- its **nature**: `REPORTED`, `OBSERVED`, `DERIVED` (formula given), `ESTIMATED` (model named) or `UNAVAILABLE` (value `null`, reason given). `SIMULATED` is refused: simulations belong to user scenarios, never to Markets data;
- its **quality**;
- the **publication rights** copied from the registry;
- its **evidence**: the exact document (release file, pinned input, archived revision) with its SHA-256, a record-level locator (match ids, club record, matrix cell) and the transformation applied.

**Fail closed.** These cases are rejected by the build (`build_markets.mjs`) and again, independently, by the CI check (`check_markets.mjs`):
- a value from a source whose rights are not `verified`, or that the **policy** does not approve;
- a value without evidence, or whose evidence does not lead back to the value (records re-read, tables recomputed, Wikipedia cells confirmed);
- money without currency and accounting basis; a financial value (no reviewed verifier exists yet);
- a 0 standing in for a missing value;
- any file whose SHA-256 differs from the policy, and any unlisted file in `data/`.

Changing the policy, or any file it pins, needs an independent GitHub review (`publication_approval.mjs`). What this rests on, and what it does not guarantee, is in [PUBLICATION-AND-ACCESS.md](PUBLICATION-AND-ACCESS.md).

## 4. Computed tables: what they are and are not
- Tables are computed by LANOVA from match results:
  - **Spain:** RFEF art. 201, through `lanova/cases/ranking.js`.
  - **England:** points, then goal difference, then goals scored. Clubs still level share their positions; head-to-head and play-offs are not applied.
- **Sanctions and points deductions are not in the source**, so a computed table can differ from the official one. Known example: Everton and Nottingham Forest, 2023/24.
- **Independent check:** the computed Premier League 2023/24 top three equals the official points (Manchester City 91, Arsenal 89, Liverpool 82).
- **Incomplete seasons** are never shown as final, and **unavailable seasons** stay empty.

## 5. Integration contract (`contract.js`, schema `lanova-market-club-context-v1`)
- **LANOVA Finance V1** (private app): REPORTED money data points may appear as **references** next to the club's own figures. They never fill Finance inputs (`financeReferences()` returns only REPORTED values; none exist today).
- **Player Intelligence:** the same LANOVA club ids are used (`es-*` from the Spain registry, `en-*` here), so a player record links to a club context by id.
- **Advantage Lab / Recruitment:** the context is information for the analyst. Fees, wages and budgets stay user assumptions; no valuation and no forecast is derived.
- **Shared Decision Workspace:** the context can be attached as dated evidence, using its schema and update date.
- **Unchanged:** authentication, subscriptions, organisation isolation and B2B functions. Markets is a static, public, read-only page in `lake-management`, so nothing in `lake-intelligence` or Railway is touched.

## 6. Reproduce
```bash
python3 scripts/markets/extract_ofb_matches.py --ofb <OpenFootballBase data-1.24.6 dir> --check   # pinned input, byte for byte
python3 scripts/markets/verify_wikipedia_results.py --check                                         # Wikipedia evidence, from the committed revisions
node scripts/markets/verify_wikipedia_sources.mjs --check                                          # independent source verification (69/69)
node scripts/markets/build_markets.mjs --check                                                    # published data, byte for byte
node scripts/markets/check_markets.mjs                                                             # publication check (CI)
node scripts/markets/propose_policy.mjs --check                                                    # policy pins the current files
node --test tests/markets.test.mjs tests/markets-gate.test.mjs tests/markets-coverage.test.mjs     # incl. adversarial tests
python3 scripts/markets/extract_wikidata_clubs.py --raw <wbgetentities dump> --check               # Wikidata identities
node scripts/markets/wikipedia_season_tables.mjs --check                                         # deductions, published tables
node scripts/markets/coverage_report.mjs --check                                                 # COVERAGE.md
node tests/markets-e2e.mjs out/markets                                                            # desktop + iPhone 13
```

Integration with PR #31 and the merge sequence: [INTEGRATION.md](INTEGRATION.md).

## 7. Blockers and next steps
1. **Club financial data:** rights review per source, then a sourced manual import.
   - **Premier League:** Companies House, the statutory accounts of each club's operating company. Reuse terms must be reviewed, and the host is not reachable from the build environment.
   - **Spain:** each club's published annual accounts (fiscal year July–June, Spanish GAAP), plus LaLiga's economic reports (legal notice not located).
   - Each figure then becomes a `REPORTED` data point with currency, fiscal year, accounting standard and the exact document reference.
2. **News and transactions:** no source with verified publication rights. Scraping is excluded, and items will be written by LANOVA from rights-cleared sources.
3. **LaLiga 2 results:** 2021–24 and 2026/27 are missing from every verified source.
4. **Governance:**
   - `main` of `lake-management` is not branch-protected (checked 30 Nov 2026): the guarantees of the publication gate are then reports, not blocks.
   - An independent second reviewer is needed to approve any authorisation change (an author cannot approve their own PR).
   - `lake-intelligence` (private, free plan) cannot protect branches.
   - A navigation link from the public site is a founder decision.
