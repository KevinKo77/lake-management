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
| `check_markets.mjs`, `schema.js`, generators | Only through review | They are pinned by the policy, so changing them is an authorisation change too. |
| Any workflow file, `CODEOWNERS`, the approval and check scripts | Only through review | They are **publication-control files** (`isControlFile` in `publication_approval.mjs`, which covers every `.github/workflows/*` file): any change to them is an authorisation change, whatever the policies say. Both approval workflows are also pinned by the policy. The authoritative job runs on `pull_request_target`, so GitHub takes the workflow and the script from the **base** branch, and the pull request's commits are only read as data. |

### Tools

- `scripts/markets/check_markets.mjs`: the independent check, fail closed. Run in CI as "Markets publication check".
- `scripts/markets/publication_approval.mjs`: the approval check. It runs in two workflow files, kept apart on purpose:
  - **"Markets publication approval (independent review)"**, in `markets-publication-approval.yml` — authoritative; `pull_request_target` is its only trigger; base-branch code only.
    - No other workflow may define a job with this name. A job skipped by an `if:` still reports a "skipped" check, and branch protection counts that as satisfied. A test enforces this.
    - It enforces approval (exit 1) for pull requests into `main`, and reports for other bases.
    - It exists for a pull request only once the workflow is on that pull request's base (see [INTEGRATION.md](INTEGRATION.md)).
    - After a review, re-run it: GitHub offers no review event that runs base-branch code.
  - "Markets publication approval (report — not authoritative)", in `markets-publication-approval-report.yml` — `pull_request` / `pull_request_review`. Informative; it never blocks and must not be made a required check.
- `scripts/markets/verify_wikipedia_sources.mjs`: independent verification of the Wikipedia sources from the committed revision bytes (section 4).
- `scripts/markets/propose_policy.mjs`: writes a policy *proposal* with the current hashes. It never approves.
- `tests/markets-gate.test.mjs`: adversarial tests for every bypass reported by the audit.

## 2. Guarantees that depend on GitHub settings or on people (explicit)

The following hold **only if** `main` has branch protection with all of the following:

- "Require a pull request before merging" (no direct push), applied to administrators too;
- "Require review from Code Owners" (`.github/CODEOWNERS` covers `lanova/markets/`, `scripts/markets/`, `lanova/cases/spain-data/`, `lanova/cases/ranking.js` and `.github/`);
- required status checks:
  - "Markets publication approval (independent review)" (the `pull_request_target` job);
  - "Markets publication check (fail closed)";
  - the other "LANOVA V3 validation" jobs;
- "Dismiss stale approvals when new commits are pushed".

**As of 30 Nov 2026, `main` of `KevinKo77/lake-management` is NOT protected.** Without protection:

- the owner, or anyone with write access, can push to `main` directly;
- a merge can ignore failing checks;
- the workflow files can be changed in the same pull request. The approval check still classifies this as an authorisation change, but nothing forces anyone to wait for it.

In that state, every guarantee in section 1 reduces to "CI reports the problem". Nothing blocks publication.

Human approval is the second dependency.

- The repository has a single maintainer account, and GitHub does not let an author approve their own pull request.
- So an authorisation change to `main` cannot be approved until a second, independent reviewer is added to `approvers` (in a reviewed policy) and to CODEOWNERS.
- Until then the approval check fails closed for `main`. This is intended.

What remains entirely human:

- whether a source's licence really permits public display (the registry records the evidence; a reviewer judges it);
- whether a committed document (for future financial accounts: a PDF) is genuine;
- residual risk: a pull request that adds a workflow reporting a check under the required name. Such a pull request is a publication-control change, and under protection it also needs code-owner review of `.github/`. GitHub cannot restrict a required check to one workflow file: "expected source" only distinguishes apps.
- the selection of the Wikipedia revision ("latest at or before the release time"). The query and its answer are logged; CI cannot re-ask Wikipedia.
- that the committed revision bytes are what Wikipedia served. Two retrievals were logged, and their SHA-1 equals MediaWiki's; CI re-checks the committed bytes against those logged values. Anyone can re-fetch `?oldid=<revid>&action=raw` and compare.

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

### Exposure of the development preview (assessment, 30 Nov 2026)

**What is exposed.** The branch, every commit of PR #32 and the githack preview are public. rawcdn.githack.com caches each commit's files permanently. They contain:

- the Markets page, unfinished and not linked from the site;
- league results and tables;
- club identities and infobox facts;
- the source registry;
- the two Wikipedia revisions (CC BY-SA 4.0, attributed).

All of this comes from sources whose publication rights are verified, and reuse is permitted with attribution. The page contains no financial figure, no personal data, no customer data and no secret.

**Risk.** Low for rights and privacy. The real exposure is **premature publicity**:

- a product page visible before the founder's decision;
- unreviewed wording;
- data that may still change.

Search engines may also index the JSON files, which `noindex` does not cover, if someone links to them.

**Proposed access controls** (none applied: each needs a founder decision; none costs money):

1. **Now (no setup).** Stop sharing githack URLs outside the review. For confidential review, use local previews: the test server on 127.0.0.1, or screenshots. Keep the rule: nothing unapproved is ever committed (enforced for `lanova/markets/data/`).
2. **Access-controlled hosted preview.** Build previews from a **private** repository or fork onto a host with an authentication gate. Example: Cloudflare Pages behind Cloudflare Access (free tier, allow-list of reviewer emails). GitHub Pages on a private repository needs a paid plan. This needs a founder account; there is no change to Railway or to the public site.
3. **Long term.** Serve pre-release Markets views inside the authenticated LANOVA app, which already has accounts and organisation isolation. That is a Railway change, outside this PR.
4. **Not a control.** `noindex`, `robots.txt` and unguessable URLs are advisory or obscurity only.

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

### Independent source verification (final re-audit)

The two revisions are committed **byte for byte** as received, in `data/sources/wikipedia/`:

- `en-2026-27-premier-league-1387135459.wikitext`;
- `en-2024-25-la-liga-1378085900.wikitext`.

They are CC BY-SA 4.0 Wikipedia content, redistributed unchanged as evidence, with attribution. `retrievals.json` logs every retrieval: route, URL, time, HTTP status, Last-Modified, size, SHA-1 and SHA-256.

| Revision | Retrievals (30 Nov 2026) | SHA-1 = MediaWiki's | SHA-256 |
|---|---|---|---|
| 1387135459 | Action API content (14:48 UTC) and `index.php?action=raw` (16:14 UTC): identical | yes | `c50aca30…4c2e09` |
| 1378085900 | `index.php?action=raw` twice (15:04 and 16:14 UTC) and Action API content (16:20 UTC, after HTTP 429 refusals): identical | yes | `d4ea9478…de4af3` |

`scripts/markets/verify_wikipedia_sources.mjs` is a second implementation: JavaScript, line-by-line parser, no network. It is independent of the Python generator. It:

- recomputes both hashes;
- reconciles **all 69 retained records** against the exact cells: **69/69 confirmed**, and 69/69 equal to the evidence file;
- writes `data/inputs/wikipedia-source-verification.json`, reproducible byte for byte.

`check_markets.mjs` runs it in CI. Altered bytes, a forged retrieval or a changed cell fail the check, even if every hash in the policy is rewritten. The Python generator also reproduces the evidence file from the committed bytes (`verify_wikipedia_results.py --check`).
