# Integration plan — PRs #31, #32, #33, #34 and the tennis decision workspace

Status on 2026-11-30. Every PR is a **draft**: nothing is merged or deployed. This plan only states the order, the
conflicts and the checks. Merging remains the founder's decision, after independent review.

## The chain

| Step | PR | Head branch | Head | Base |
|---|---|---|---|---|
| 1 | #31 Player Intelligence V1 | `development/lanova-player-intelligence-v1-20261124` | `8af95e3` | `main` (`3655968`) |
| 2 | #32 Market Intelligence V1 | `development/lanova-market-intelligence-v1-20261130` | `ae0c88f` | #31 |
| 3 | #33 Football coverage expansion | `development/lanova-football-coverage-v1-20261130` | `ac2c4f7` | #32 |
| 4 | #34 Tennis readiness V1 | `development/lanova-tennis-readiness-v1-20261130` | `f4581ba` | #32 |
| 5 | Tennis decision workspace (this PR) | `development/lanova-tennis-decision-workspace-v1-20261130` | see PR | #34 |

#33 and #34 are siblings on #32. This PR stacks on #34.

## Conflicts measured (`git merge-tree`, 2026-11-30)

| Pair | Shared files | Result |
|---|---|---|
| #31 → `main` | — | #31 is 3 commits ahead and 0 behind `main`: fast-forward possible |
| #32 → #31 | — | #32 contains #31: no conflict |
| #33 ∥ #34 | `.github/workflows/lanova-v3-validation.yml`, `lanova/markets/index.html` | `index.html` **merges automatically** (different lines). The **workflow conflicts**: both edit the base-branch list, the head-ref condition and the matrix |
| this PR ∥ #33 | `.github/workflows/lanova-v3-validation.yml` | The same three workflow lines. No data, code or test file is shared: tennis lives under `lanova/markets/tennis/`, `scripts/markets/tennis/` and `tests/*tennis*`, and its only change to shared presentation is new rules at the end of `markets.css` |

The workflow conflict is mechanical. Keep the union of:

- the base branches;
- the head refs;
- the matrix entries `markets-check` (#33's extended command), `tennis-check`, `tennis` and `tennis-workspace`.

## Safest sequence

1. **#31** into `main`. Gates: unit tests, Player Intelligence publication gate, browser suites, Advantage baseline.
2. **#32** into `main` (rebased on `main` after step 1). Gates:
   - Markets publication check;
   - `markets-publication-approval`: an independent approval at the exact head is required, because the publication policy is new;
   - unit and browser tests.
3. **#33** (football) into `main`. It widens publication authority (`wikipedia-en-season-pages`), so the approval workflow flags it as an authorisation change: independent review. Gates:
   - Markets check, run after rebuild, with season tables, season results, the Python verifier, source verification and the coverage report, all reproducing byte for byte;
   - Markets browser tests.
4. **#34** (tennis readiness), rebased on `main` after step 3. Resolve the workflow lines as above, then rerun every gate. Gates:
   - tennis publication gate;
   - tennis manifest, approval PENDING;
   - tennis browser tests;
   - the full Markets regression.
5. **This PR**, rebased on `main` after step 4. Gates:
   - tennis gate, including the private-workspace rule and the approved-models registry;
   - decision unit tests;
   - workspace browser tests on desktop and iPhone 13;
   - the Finance demo and engine checks (the adapter imports the engine unchanged).

At every step:

- rerun the full matrix on the rebased head;
- run the Markets check and `propose_policy.mjs --check`, so that a rebase cannot silently change a pinned hash;
- run `propose_manifest.mjs --check` once tennis is in.

**No step deploys anything.** GitHub Pages publication of `main` and any Railway change are separate founder decisions.

## Dependencies that are not code

- **Markets and tennis publication approvals:** an independent code owner is required (the same blocker as #32).
- **ATP data:** commercial publication rights. Until they exist, no tennis value is published (#34).
- **Quantitative models:** GPT Work's validated specifications and validation reports. Until they exist, the approved-model registry stays empty and the workspace shows no probability or projection.
- **Protected-ranking regulation:** the exact rule version, verified by a named person. Until then, every protected-ranking entry stays blocked.
