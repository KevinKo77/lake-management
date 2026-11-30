# LANOVA Markets · Tennis — integration readiness V1

Tennis is a section of **LANOVA Markets**, not a separate product. It shares the Markets shell (header, styles, tabs),
the data-point contract (`lanova/markets/schema.js`), the source-and-rights registry format, and the fail-closed
publication model (pinned hashes, independent approval). Football pages link to it (`Tennis` tab), and it links back.

**Status:** technical foundation only. **No tennis value is published.** The ATP Top 300 research dataset (GPT Work)
has unresolved commercial publication rights. It is **not in this repository**, and the tooling prevents it from being
committed. Development uses **fictional fixtures** (`tests/fixtures/tennis/`).

## Architecture

| Layer | File | What it does |
|---|---|---|
| Contracts | `contracts.js` | Player, tournament/edition, ranking snapshot, match, participation, prize money. Validation of structure, identities, scores (sets, tie-breaks, match tie-break, advantage final set, retirements, walkovers) and consistency (edition surface and format, dates, rank/points order). Descriptive views: ranking history, record by surface, participation, draw by round. |
| Rights | `rights.js` | Three states per value: *available* (verified source), *restricted* (value withheld, only the fact remains), *unavailable* (no source). A restricted identity hides the player entirely. Restricted ranking or match provenance removes the whole list. `publicationProblems` refuses fixtures, unverified sources and unapproved sources. |
| Registry | `source-registry.json` | Tennis sources: the GPT Work research dataset and the ATP Tour, both **pending-review**. Provider evaluation is GPT Work's mission; providers are added only after that review. |
| Ingestion | `scripts/markets/tennis/ingest.mjs` | CSV/JSON plus a column mapping (`mapping.example.json`) → `lanova-tennis-dataset-v1` and a validation report. Identity comes only from the tour id, never from a name. Every value carries its source, input file SHA-256, row and column. A missing column gives *unavailable*, never a default. A ranking snapshot with missing points is refused. **Guard:** when the source is not verified, the output must be outside the repository or under the git-ignored `.private/`. |
| Public build | `scripts/markets/tennis/build_tennis.mjs` | `data/tennis.json` is built only from approved inputs (`data/inputs/`). Today it holds no player, only the reason and the pending sources. |
| Gate | `scripts/markets/tennis/check_tennis.mjs` (CI) | The public file reproduces and passes the contracts with rights. Pinned files match `publication-manifest.json`. **No tracked file** carries a value attributed to a restricted source. Tennis datasets exist only as the public file or as fictional fixtures. `.private/` is ignored. |
| Manifest | `publication-manifest.json`, `propose_manifest.mjs` | Approved sources (none) and pinned hashes. It is a proposal (PENDING): approval is a GitHub review by an independent code owner, as for Markets. |
| UI | `index.html`, `app.js` | Overview (availability matrix), players (search, nationality filter), profile (rank, age, prize money, ranking chart, record by surface, participation, sourced facts), compare (up to 4), tournaments (editions, results by round), sources. Public mode verifies SHA-256 against the manifest. `?fixtures=1` shows fictional data under a permanent notice. |

## Data contracts (summary)

- **Player**
  - `id` = `tn-<tour>-<tourId>`, stable, from the tour id; `tour`, `tourId` (ATP: 4 characters), `name`, `wikidataQid`.
  - Data points: `identity`, `birthDate`, `nationality` (sporting nationality as listed by the tour, not citizenship),
    `prizeMoney.ytd` and `prizeMoney.career` (REPORTED money, currency, gross official prize money — not income).
  - Age is DERIVED on the as-of date.
- **Tournament / edition**
  - Category (grand-slam … 250, challenger, itf…), surface (hard, clay, grass, carpet), indoor, dates.
  - Best-of, final-set tie-break (0 = advantage, 7, 10), draw size, edition prize money.
- **Ranking snapshot**: `{tour, date, entries[{player, rank, points}], provenance}`. Historical rankings are a list of
  snapshots; nothing is interpolated.
- **Match**
  - Edition, round (Q1…F, RR), date, surface, best-of, winner, loser.
  - Score by set from the winner's side, with tie-break points.
  - Completion: completed, retired, walkover, defaulted or abandoned.
- **Participation**: derived from the matches present (round reached, matches won); a missing match stays missing.

## What is deliberately not here

- No score, rating, Elo, ranking projection or valuation. The tennis quantitative methodology is GPT Work's mission
  and is not validated. The research score of the earlier lake-intelligence prototype is **not** reused.
- No evaluation of historical data providers (GPT Work's mission).
- No ATP data, and no scraping. No paid subscription.

## Using the research dataset privately (development only)

Run from the repository root:

```bash
node scripts/markets/tennis/ingest.mjs --input /path/outside/repo/atp-top300.csv --mapping my-mapping.json \
  --source gpt-work-atp-top300-research-2026 --as-of 2026-11-16 --out .private/atp-top300
```

The command refuses any `--out` inside the repository other than `.private/`. The report lists structural problems.
Its public view shows 0 players, because the source is pending review. Nothing from it may be committed, and the CI
gate fails if a value attributed to that source appears in any tracked file.

## To publish tennis data (founder decisions, in order)

1. A source with **verified** publication rights (licence or written permission covering commercial display),
   recorded in `source-registry.json` with its evidence.
2. Its dataset placed in `data/inputs/` (built by the ingestion pipeline).
3. Run `propose_manifest.mjs --sources <id>`, `build_tennis.mjs`, then `check_tennis.mjs`.
4. Independent code-owner approval of the pull request.

## Dependencies and integration sequence

- **Base:** `development/lanova-market-intelligence-v1-20261130` @ `ae0c88f` (PR #32), which itself depends on PR #31.
  It reuses `lanova/markets/schema.js` unchanged.
- **Independent of PR #33** (football coverage). The only shared files are:
  - `lanova/markets/index.html`: the `Tennis` tab in the nav line; PR #33 changes the meta and lead lines;
  - `.github/workflows/lanova-v3-validation.yml`: the base-branch list, the head-ref condition and two matrix
    entries. PR #33 edits the same lines.

  Whichever merges second needs a trivial, mechanical rebase of those lines.
- **Suggested order:** PR #31 → PR #32 → PR #33 → this PR.
