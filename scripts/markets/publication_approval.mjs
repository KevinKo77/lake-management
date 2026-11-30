/**
 * Markets publication approval — the step that the data, the registry, the manifest and the policy cannot perform on
 * their own. A pull request is an AUTHORISATION CHANGE when it changes the publication policy or any file the policy
 * pins (data, inputs, generators, checker) or adds a file under lanova/markets/data/. Such a pull request is authorised
 * only by a GitHub review, recorded by GitHub (not by any file of the pull request):
 *   - state APPROVED, given on the exact head commit (a later push voids it);
 *   - by an approver listed in the policy of the BASE branch (already reviewed), never by the pull request's author;
 *   - and not superseded by a later "changes requested" or a dismissal from the same reviewer.
 * The authoritative CI job runs on pull_request_target: GitHub takes the workflow AND this script from the base branch,
 * and the pull request's commits are only read as data (git diff / git show), never executed — so a pull request can
 * neither change the check that judges it nor skip it by editing the workflow. Changes to the workflow, CODEOWNERS or
 * this script are themselves authorisation changes (CONTROL_FILES). Enforced (exit 1) when the base is main.
 * If the reviews cannot be read, the result is NOT AUTHORISED (fail closed).
 * Trust anchor: GitHub's review record and branch protection — not cryptography. See PUBLICATION-AND-ACCESS.md.
 * Usage: node publication_approval.mjs --base <branch> [--head <sha>] [--pr <n>] [--repo owner/name] [--enforce|--report-only] [--offline]
 */
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

export const POLICY = 'lanova/markets/publication-policy.json';
export const DATA_PREFIX = 'lanova/markets/data/';
// Files that control who may authorise publication. A change to any of them is an authorisation change whatever the
// policies say (the list lives in this script, which CI takes from the base branch, so a pull request cannot shorten it).
export const APPROVAL_WORKFLOW = '.github/workflows/markets-publication-approval.yml';
export const CONTROL_FILES = Object.freeze([APPROVAL_WORKFLOW, '.github/workflows/markets-publication-approval-report.yml', '.github/workflows/lanova-v3-validation.yml', '.github/CODEOWNERS', 'scripts/markets/publication_approval.mjs', 'scripts/markets/check_markets.mjs']);
// Any workflow file (a new one could report a check under the required name) and any CODEOWNERS location.
export const isControlFile = f => CONTROL_FILES.includes(f) || f.startsWith('.github/workflows/') || /(^|\/)CODEOWNERS$/.test(f);

/** What a pull request changes, from the point of view of publication authority. */
export function analyseChange({basePolicy, headPolicy, changed}) {
  const reasons = [], widened = [];
  const control = changed.filter(isControlFile);
  if (control.length) reasons.push(`publication-control files changed: ${control.join(', ')}`);
  if (!basePolicy && !headPolicy) {   // Markets not present on either side: data or control files are still changes
    const data = changed.filter(f => f.startsWith(DATA_PREFIX));
    if (data.length) reasons.push(`Markets data added without a publication policy: ${data.slice(0, 12).join(', ')}`);
    return {bootstrap: false, authorisationChange: reasons.length > 0, widened, reasons};
  }
  if (!basePolicy) return {bootstrap: true, authorisationChange: true, widened, reasons: [...reasons, 'the base branch has no reviewed Markets publication policy: the whole policy is introduced by this pull request']};
  const pinned = new Set([...Object.keys(basePolicy.artifacts ?? {}), ...Object.keys(headPolicy?.artifacts ?? {})]);
  if (changed.includes(POLICY)) reasons.push('the publication policy is changed');
  const touched = changed.filter(f => f !== POLICY && !isControlFile(f) && (pinned.has(f) || f.startsWith(DATA_PREFIX)));
  if (touched.length) reasons.push(`approved artifacts changed: ${touched.slice(0, 12).join(', ')}${touched.length > 12 ? ` (+${touched.length - 12})` : ''}`);
  if (!headPolicy) widened.push('the publication policy is deleted');
  else {
    if (headPolicy.defaultDecision !== 'DENY') widened.push(`defaultDecision is "${headPolicy.defaultDecision}"`);
    const added = (headPolicy.approvedSources ?? []).filter(s => !(basePolicy.approvedSources ?? []).includes(s));
    if (added.length) widened.push(`sources newly approved for publication: ${added.join(', ')}`);
    const unpinned = Object.keys(basePolicy.artifacts ?? {}).filter(f => !(f in (headPolicy.artifacts ?? {})));
    if (unpinned.length) widened.push(`files no longer pinned: ${unpinned.join(', ')}`);
    if ((basePolicy.artifacts ?? {})[APPROVAL_WORKFLOW] && !(headPolicy.artifacts ?? {})[APPROVAL_WORKFLOW]) widened.push('the approval workflow is no longer pinned');
    if (JSON.stringify([...(headPolicy.approvers ?? [])].sort()) !== JSON.stringify([...(basePolicy.approvers ?? [])].sort())) widened.push('the list of approvers is changed');
  }
  return {bootstrap: false, authorisationChange: reasons.length > 0 || widened.length > 0, widened, reasons};
}

/** Decision from GitHub reviews. reviews = GitHub REST objects {user:{login}, state, commit_id, submitted_at}. */
export function decide({analysis, reviews, reviewsError = null, headSha, approvers, author}) {
  if (!analysis.authorisationChange) return {authorised: true, message: 'no publication-authorisation change in this pull request'};
  if (reviewsError) return {authorised: false, message: `NOT AUTHORISED: GitHub reviews could not be read (${reviewsError}) — fail closed`};
  if (!approvers?.length) return {authorised: false, message: 'NOT AUTHORISED: no approver is defined by the base branch'};
  const last = new Map();
  for (const r of [...reviews].sort((a, b) => String(a.submitted_at).localeCompare(String(b.submitted_at)))) if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) last.set(r.user?.login, r);
  const ok = [...last.values()].filter(r => r.state === 'APPROVED' && r.commit_id === headSha && approvers.includes(r.user?.login) && r.user?.login !== author);
  if (ok.length) return {authorised: true, message: `AUTHORISED by ${ok.map(r => r.user.login).join(', ')} at ${headSha}`};
  return {authorised: false, message: `NOT AUTHORISED: no approval on ${headSha?.slice(0, 12)} by an approver other than the author (${approvers.join(', ')}; author ${author ?? 'unknown'})`};
}

/** Approvers on the base: its policy's list; when the base has no policy (bootstrap), the code owners of .github/ on the base. */
export function baseApprovers(basePolicy, baseCodeowners) {
  if (basePolicy) return basePolicy.approvers ?? [];
  const line = (baseCodeowners ?? '').split('\n').find(l => /^\/\.github\/\s/.test(l));
  return line ? [...line.matchAll(/@([A-Za-z0-9-]+)/g)].map(m => m[1]) : [];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  const git = (...a) => execFileSync('git', a, {encoding: 'utf8', maxBuffer: 1 << 28});
  const show = (ref, p) => { try { return execFileSync('git', ['show', `${ref}:${p}`], {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore']}); } catch { return null; } };
  const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
  const pr = event.pull_request ?? {}, base = arg('--base') ?? pr.base?.ref, head = arg('--head') ?? pr.head?.sha ?? git('rev-parse', 'HEAD').trim();
  if (!base) { console.error('FAIL publication approval: base branch unknown'); process.exit(1); }
  const baseRef = `origin/${base}`, mb = git('merge-base', baseRef, head).trim();
  const changed = git('diff', '--name-only', '--no-renames', mb, head).split('\n').filter(Boolean);
  const parse = t => { try { return t === null ? null : JSON.parse(t); } catch { return {invalid: true}; } };
  const basePolicy = parse(show(baseRef, POLICY)), headPolicy = parse(show(head, POLICY));
  const analysis = analyseChange({basePolicy, headPolicy, changed});
  const approvers = baseApprovers(basePolicy, show(baseRef, '.github/CODEOWNERS'));
  let reviews = [], reviewsError = null;
  const number = arg('--pr') ?? pr.number, repo = arg('--repo') ?? process.env.GITHUB_REPOSITORY;
  if (analysis.authorisationChange) {
    if (process.argv.includes('--offline') || !number || !repo || !process.env.GITHUB_TOKEN) reviewsError = 'no pull request, repository or token available';
    else {
      try {
        for (let page = 1; page < 20; page++) {
          const r = await fetch(`https://api.github.com/repos/${repo}/pulls/${number}/reviews?per_page=100&page=${page}`, {headers: {authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json'}});
          if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = await r.json(); reviews.push(...b); if (b.length < 100) break;
        }
      } catch (e) { reviewsError = e.message; }
    }
  }
  const d = decide({analysis, reviews, reviewsError, headSha: head, approvers, author: pr.user?.login ?? arg('--author')});
  const enforce = !process.argv.includes('--report-only') && (process.argv.includes('--enforce') || base === 'main');
  console.log(`base ${base} (${mb.slice(0, 12)}) → head ${head.slice(0, 12)}; ${changed.length} changed file(s)${analysis.bootstrap ? '; BOOTSTRAP: no reviewed policy on the base' : ''}`);
  for (const r of analysis.reasons) console.log(`  authorisation change: ${r}`);
  for (const w of analysis.widened) console.log(`  WIDENS publication authority: ${w}`);
  if (d.authorised) console.log(`PASS publication approval: ${d.message}`);
  else if (enforce) { console.error(`FAIL publication approval: ${d.message}`); process.exit(1); }
  else console.log(`PASS (report only — ${process.argv.includes('--report-only') ? 'informative run, the authoritative check runs from the base branch' : `base "${base}" is not published`}) publication approval: ${d.message}`);
}
