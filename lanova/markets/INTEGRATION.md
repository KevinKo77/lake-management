# Markets (PR #32) — dependency on Player Intelligence (PR #31) and integration sequence

Prepared on 30 Nov 2026. **Nothing here has been merged or deployed.** Each merge below is a founder decision, taken after an independent review.

## 1. Exact dependency

| | Value (30 Nov 2026) |
|---|---|
| `main` | `36559685b50972e7bf045a79540237082fbc9edb` |
| PR #31 (Player Intelligence), base `main` | head `8af95e361d1871f693235a64e749f5bd8cfcaee7`, draft, mergeable (clean). Its merge base with `main` is `3655968`. |
| PR #32 (Markets), base `development/lanova-player-intelligence-v1-20261124` | Stacked directly on `8af95e3`, the merge base of PR #32 with its base. It contains every PR #31 commit unchanged. |

**What Markets needs from PR #31**

- **No code dependency.** No Markets module imports Player Intelligence code.
  - `contract.js` only exposes `consumers.playerIntelligence.clubId`. This is the shared LANOVA club id convention, which comes from the Spain registry (PR #30, already on `main`).
- **Configuration dependency.** Both PRs change exactly two files:
  - `.github/CODEOWNERS` — created by PR #31; PR #32 adds the Markets, Spain data and `ranking.js` entries;
  - `.github/workflows/lanova-v3-validation.yml` — PR #31 adds the PI branch and PI jobs; PR #32 adds the Markets branch and the jobs "Markets publication check" and "Browser · Markets V1".
- **Shared gate.**
  - The PI publication gate (`scripts/player-intelligence/publication_gate.mjs`, PR #31) scans every tracked file of the public tree, including the Markets files.
  - The Markets gate is independent of it.

**What PR #31 needs from Markets: nothing.** PR #31 can be integrated alone.

## 2. Prerequisites (founder; the code cannot do this)

1. **An independent second reviewer**, i.e. a GitHub account other than `KevinKo77`.
   - GitHub does not let an author approve their own pull request.
   - The approval check refuses the author and any approver not listed on the base branch.
   - Without a second reviewer, **no authorisation change can ever be approved** (fail closed).
   - Add the reviewer:
     - to `approvers` in `lanova/markets/publication-policy.json`;
     - to `.github/CODEOWNERS`, at least on the `/.github/` line, since the approvers on a bootstrap base are read from that line.
2. **Branch protection on `main`:**
   - require a pull request;
   - require review from Code Owners;
   - dismiss stale approvals when new commits are pushed;
   - apply to administrators;
   - required status checks:
     - "Markets publication approval (independent review)" — the `pull_request_target` job in `markets-publication-approval.yml`, **not** the "report" job;
     - "Markets publication check (fail closed)";
     - "Publication gate · Player Intelligence (fail closed)";
     - the other "LANOVA V3 validation" jobs.

## 3. Integration sequence (no step is performed by this PR)

| Step | Action | Check |
|---|---|---|
| 0 | Prerequisites 1–2 | Branch protection visible through the API (`branches/main/protection` no longer returns 404) |
| 1 | **Bootstrap the publication controls on `main`** with a code-only PR containing no data: the two `markets-publication-approval*.yml` workflows, `scripts/markets/publication_approval.mjs` and the CODEOWNERS entries. Reviewed by the independent reviewer. | The authoritative job runs on `pull_request_target`, so it only exists for pull requests **after** the workflow is on the base. Before this step, the authoritative check cannot run for PRs to `main`. |
| 2 | Re-audit, then merge **PR #31** into `main`. | PI gate and PI suites green on the merge commit. |
| 3 | Retarget **PR #32** to `main`. GitHub does this when the PI branch is deleted after step 2; otherwise edit the base. Update the branch by **merging** `main` into it (no rebase, no force-push) only if `main` moved. | `node scripts/markets/propose_policy.mjs --check` passes. If a merge changed a pinned file, regenerate the policy proposal: that is an authorisation change, reviewed in step 4. |
| 4 | The authoritative job runs from `main`. With no policy on `main`, it classifies the PR as a bootstrap: the whole policy is introduced. The independent reviewer approves the **exact head commit**, then re-runs the job. | "Markets publication approval (independent review)" reports `AUTHORISED by <reviewer> at <sha>`. |
| 5 | Merge PR #32 (founder decision). GitHub Pages then serves `/lanova/markets/` (`noindex`, no navigation link). | Every required check is green on `main`. |
| 6 | Later | Any change to data, pinned code, the policy or a control file goes through a PR that needs step 4 again. A navigation link from the site is a separate founder decision. |

**Expected conflicts when PR #31 is unchanged: none.** PR #32 already contains `8af95e3`, so merging PR #31 first is a strict prefix.

If PR #31 receives new commits:

- merge them into the PR #32 branch;
- the two shared files (`CODEOWNERS`, `lanova-v3-validation.yml`) are the only possible conflicts;
- both are publication-control files, so the result needs the independent approval anyway.

## 4. Football Coverage Expansion V1 (Serie A, EFL Championship, Bundesliga) — stacked on PR #32

| | Value (30 Nov 2026) |
|---|---|
| Branch | `development/lanova-football-coverage-v1-20261130` |
| Explicit base | `ae0c88f3e812bb6eacf592234d3f546b5f91b3c4` (head of PR #32, which contains PR #31 `8af95e3`) |
| Pull request base | `development/lanova-market-intelligence-v1-20261130` (PR #32's branch). PR #31, #32 and the coordination PR (lake-intelligence #62) are not modified. |

**Dependency.** This work extends Markets, which exists only on the PR #32 branch. It reuses every Markets component unchanged in design:

- data-point contract, schema and financial schema;
- source registry, publication policy, checker and approval controls;
- extraction from the pinned OpenFootballBase release;
- Wikipedia evidence chain;
- the RFEF engine `lanova/cases/ranking.js`, unchanged and also used for Serie A;
- the UI.

**Sequence** (extends section 3; nothing performed here):

1. Steps 0–5 above: governance prerequisites, bootstrap of the approval controls, PR #31, then PR #32 into `main`.
2. Retarget this pull request to `main`. GitHub does this when the PR #32 branch is deleted after its merge.
   - If `main` moved, merge `main` into this branch (no rebase).
   - Regenerate the policy proposal (`propose_policy.mjs`).
3. Independent approval at the exact head. This PR is an authorisation change:
   - new data;
   - a newly approved source (`wikipedia-en-season-pages`, which widens publication authority);
   - changed pinned code;
   - a changed validation workflow.
4. Merge by founder decision.

**Expected conflicts:** none while PR #32 is unchanged (strict prefix). If PR #32 changes, its Markets data files and the policy will conflict by design. Rebuild and regenerate them; never hand-merge generated files.
