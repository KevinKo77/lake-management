# Markets — publication trust boundary, previews and access

This document says what the Markets publication gate guarantees, what it does not, and on what each guarantee rests.
There is **no cryptographic trust anchor** in this design: no signature, no key held outside the repository. The
independent anchors are GitHub's own records (reviews, branch protection) and the people who review.

## 1. What can and cannot authorise publication

| Element | Can it authorise data? | Why |
|---|---|---|
| A data file (`data/*.json`) | No | Its SHA-256 must equal the one in `publication-policy.json`; every value is re-verified from its evidence. |
| `manifest.json` | No | It is an output like the others, pinned by the policy; it is no longer the reference. |
| `source-registry.json` | No | Pinned by the policy, and a source publishes only if the **policy** lists it in `approvedSources` *and* its registry entry has the reviewed hash (`registryEntries`). Flipping `rights.status` to `verified` changes nothing. |
| Labels `REPORTED` / `OBSERVED` / `DERIVED` | No | A non-null value needs evidence (document + SHA-256, record locator, transformation) that `check_markets.mjs` re-reads: club facts and identities are read back from the source record, every league table is recomputed from the listed results, every Wikipedia-sourced result needs a confirmed revision cell. Evidence of a kind the checker cannot re-verify is refused. Financial values are refused until a reviewed verifier for them exists. |
| `publication-policy.json` | Only through review | Anyone can edit it. A pull request that changes it, or any file it pins, is an **authorisation change**: `publication_approval.mjs` requires an APPROVED GitHub review on the exact head commit, by an approver listed on the **base** branch, other than the author. Text inside the policy (`approval` block) cannot approve itself. |
| `check_markets.mjs`, `schema.js`, generators | Only through review | They are pinned by the policy, so changing them is an authorisation change too. The approval check itself is run from the **base** branch copy. |

### Tools

- `scripts/markets/check_markets.mjs`: the independent check, fail closed. Run in CI as "Markets publication check".
- `scripts/markets/publication_approval.mjs`: the approval check. Workflow `.github/workflows/markets-publication-approval.yml`.
  - It enforces approval (exit 1) for pull requests into `main`.
  - For other bases it reports only, because those bases are not published.
- `scripts/markets/propose_policy.mjs`: writes a policy *proposal* with the current hashes. It never approves.
- `tests/markets-gate.test.mjs`: adversarial tests for every bypass reported by the audit.

## 2. Guarantees that depend on GitHub settings or on people (explicit)

The following hold **only if** `main` has branch protection with all of the following:

- "Require a pull request before merging" (no direct push), applied to administrators too;
- "Require review from Code Owners" (`.github/CODEOWNERS` covers `lanova/markets/`, `scripts/markets/`, `lanova/cases/spain-data/`, `lanova/cases/ranking.js` and `.github/`);
- required status checks:
  - "Markets publication approval (independent review)";
  - "Markets publication check (fail closed)";
  - the other "LANOVA V3 validation" jobs;
- "Dismiss stale approvals when new commits are pushed".

**As of 30 Nov 2026, `main` of `KevinKo77/lake-management` is NOT protected.** Without protection:

- the owner, or anyone with write access, can push to `main` directly;
- a merge can ignore failing checks;
- the workflow files can be changed in the same pull request.

In that state, every guarantee in section 1 reduces to "CI reports the problem". Nothing blocks publication.

Human approval is the second dependency.

- The repository has a single maintainer account, and GitHub does not let an author approve their own pull request.
- So an authorisation change to `main` cannot be approved until a second, independent reviewer is added to `approvers` (in a reviewed policy) and to CODEOWNERS.
- Until then the approval check fails closed for `main`. This is intended.

What remains entirely human:

- whether a source's licence really permits public display (the registry records the evidence; a reviewer judges it);
- whether a committed document (for future financial accounts: a PDF) is genuine;
- the selection of the Wikipedia revision. The checker verifies the cells against the recorded wikitext hash only when the revision is re-fetched. CI does not fetch: the hash and revision id let anyone re-check.

## 3. Previews and access

| Kind | Who can see it | Notes |
|---|---|---|
| **Local development preview** (`python3 -m http.server` or the test server, on 127.0.0.1) | Only the person running it | Shows whatever is in the working tree, including uncommitted files. |
| **Public static preview of a commit** (`rawcdn.githack.com/KevinKo77/lake-management/<sha>/lanova/markets/`, or raw.githubusercontent.com) | **Anyone on the internet** with the URL | Serves any committed file of any branch of this public repository. It is not a staging area: it is publication. |
| **GitHub Pages production** (the site's domain, from `main`) | Anyone | Indexed by search engines unless `noindex`. |
| **Access-controlled** | Nobody, today | No access-controlled environment exists for Markets. Authentication exists only in the separate LANOVA app (Railway), which is not modified here. |

Consequences:

- `<meta name="robots" content="noindex, nofollow">` asks search engines not to index the page. It is **not access control**: the page and its data stay publicly readable by URL.
- The **whole `lake-management` repository is public**. Every committed file, on every branch, including draft pull requests and earlier commits, is publicly reachable.
- So an unpublished or unapproved dataset must **never be committed**, not even on a development branch "for preview". The Markets data in this pull request contain only data from rights-verified sources (`approvedSources`: OpenFootballBase data-1.24.6 and the LANOVA Spain data). Financial figures are absent: every one is `null` with its reason.
- The policy refuses any file under `lanova/markets/data/` that it does not list. This catches an unapproved file in CI. It cannot "unpublish" it: once pushed, a file stays in the public history.

## 4. Wikipedia-derived results (CC BY-SA 4.0)

The OpenFootballBase release took some scores from Wikipedia season results matrices. `sourceRef` named only the openfootball fixture file, not the Wikipedia page.

`scripts/markets/verify_wikipedia_results.py` restores the provenance of each of those scores. It records:

- the page and the revision current when the release was generated (2026-11-23T13:49:13Z);
- the revision id, timestamp, MediaWiki SHA-1 and the SHA-256 of the wikitext;
- per result, the matrix cell (`match_HOME_AWAY`) and whether it agrees.

The output is `data/inputs/wikipedia-results-evidence.json`.

- Revisions as of 30 Nov 2026:
  - "2026–27 Premier League" revision 1387135459 (59 results);
  - "2024–25 La Liga" revision 1378085900 (10 results).
  - In both cases the SHA-1 of the text equals the SHA-1 published by MediaWiki for the revision.
- **69/69 cells agree.** One club name is matched through an alias: "RC Celta de Vigo" = "Celta de Vigo".
  - The alias comes from the verified LANOVA Spain registry, for the same Wikidata QID (Q8749).
  - The match is recorded in the row.
- A score is used only if its cell agrees.
- Otherwise the score is excluded and the table says so.
- Attribution, per revision, is in that file and in the `attribution` of the published files: "Wikipedia contributors, page, revision, timestamp; CC BY-SA 4.0".
- Tables built with these results are published under CC BY-SA 4.0.
