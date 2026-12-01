/**
 * LANOVA Markets · Tennis Decision Workspace (/lanova/markets/tennis/workspace/) in Chromium, desktop then iPhone 13.
 * Hypothetical demonstration and an in-memory "private" file (never written to disk). Every figure shown is compared
 * with the decision modules; the page must make no request carrying workspace data.
 * Usage: node tests/tennis-workspace-e2e.mjs [out dir]
 */
import http from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync, mkdirSync, writeFileSync, statSync} from 'node:fs';
import {join, resolve, extname, normalize} from 'node:path';
import assert from 'node:assert/strict';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const out = resolve(process.argv[2] ?? 'outputs/tennis-workspace'); mkdirSync(out, {recursive: true});
const ROOT = resolve('.'), TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json'};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(ROOT, p));
  try { if (!f.startsWith(ROOT) || !statSync(f).isFile()) throw 0; res.writeHead(200, {'content-type': TYPES[extname(f)] ?? 'application/octet-stream'}); res.end(readFileSync(f)); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
import {compareScenarios} from '../lanova/markets/tennis/decision/planning.js';
import {calendarOptions} from '../lanova/markets/tennis/decision/eligibility.js';
import {evaluateWalkthrough, evaluateExplorer, Pilot} from '../lanova/markets/tennis/decision/pilot/engine.js';
const BASE = `http://127.0.0.1:${server.address().port}`, URL0 = `${BASE}/lanova/markets/tennis/workspace/`;
const WS = JSON.parse(readFileSync('tests/fixtures/tennis/workspace-hypothetical.json', 'utf8')), CMP = compareScenarios(WS), OPT = calendarOptions(WS);
const checks = [], errors = [], requests = [];
const t = async (name, fn) => { try { await fn(); checks.push({name, status: 'PASS'}); console.log('PASS', name); } catch (e) { checks.push({name, status: 'FAIL', error: String(e.message).split('\n').slice(0, 5).join(' | ')}); console.log('FAIL', name, '\n  ', String(e.message).split('\n').slice(0, 5).join('\n   ')); } };
const browser = await chromium.launch();
async function open(opts, query = '') {
  const c = await browser.newContext({...opts, reducedMotion: 'reduce', acceptDownloads: true});
  await c.route(/fonts\.(googleapis|gstatic)\.com|railway\.app/, r => r.abort());
  const page = await c.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('request', r => requests.push({url: r.url(), method: r.method(), body: r.postData()}));
  await page.goto(`${URL0}${query}`); await page.waitForSelector('#ws section, #ws [role="alert"]'); return {c, page};
}
const tab = async (page, id) => { await page.click(`[data-wtab="${id}"]`); await page.waitForSelector('#ws section'); };
const money = v => `EUR ${Math.round(v).toLocaleString('en-GB')}`;
const DESK = {viewport: {width: 1440, height: 900}};
const {page, c: desk} = await open(DESK);

await t('1 · start: nothing loaded, the privacy statement is shown; noindex', async () => {
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow');
  assert.match(await page.innerText('[data-start]'), /read in this browser only: nothing is uploaded, stored or sent/); assert.equal(await page.isHidden('#ws-mode'), true);
});

await t('2 · hypothetical demonstration: permanent HYPOTHETICAL notice; unverified approval and rules shown as such', async () => {
  await page.click('[data-demo]'); await page.waitForSelector('[data-player]');
  assert.match(await page.innerText('#ws-mode'), /HYPOTHETICAL DEMONSTRATION/); assert.match(await page.innerText('[data-pr-approval]'), /unverified/);
  assert.match(await page.innerText('[data-regulations]'), /unverified/); await page.screenshot({path: join(out, 'workspace_overview_desktop.png'), fullPage: true});
});

await t('3 · calendar: every route status equals the eligibility module; protected-ranking entries are blocked', async () => {
  await tab(page, 'calendar');
  for (const [id, opts] of Object.entries(OPT.options)) for (const o of opts) assert.equal(await page.getAttribute(`tr[data-tournament="${id}"] td[data-route="${o.route}"] [data-status]`, 'data-status'), o.status, `${id} ${o.route}`);
  assert.ok(Object.values(OPT.options).every(os => os.find(o => o.route === 'protected-ranking').status !== 'eligible'));
  assert.match(await page.innerText('[data-deadlines]'), /2026-11-24 — hyp-coastal-250 \(mainDraw\) passed/);
});

await t('4 · scenarios: comparison equals the planning module; none actionable; a new scenario can be created', async () => {
  await tab(page, 'scenarios'); const txt = await page.innerText('[data-compare]');
  for (const s of CMP.scenarios) { assert.ok(txt.includes(money(s.spend)), `${s.id} spend`); assert.ok(txt.includes(money(s.lowestCash)), `${s.id} lowest cash`); }
  assert.equal(await page.locator('[data-compare] [data-status="actionable"]').count(), 0);
  await page.fill('#sname', 'Test scenario'); await page.selectOption('[data-edit="0"]', ''); await page.click('[data-add]'); await page.waitForSelector('[data-compare]');
  assert.match(await page.innerText('[data-compare] thead'), /Test scenario/);
});

await t('5 · budget and cash: allocation and lowest cash from the LANOVA Finance engine; points ledger; no validated model', async () => {
  await tab(page, 'budget'); const e = CMP.evaluations[0];
  assert.match(await page.innerText(`[data-cash="${e.scenario}"]`), new RegExp(`Lowest month-end cash ${money(e.cash.lowestCash)}.*finance-1\\.1`));
  await tab(page, 'points'); assert.match(await page.innerText('[data-ledger]'), /Ledger 520 points .* reconciles/);
  assert.equal((await page.locator('[data-expiry] tbody tr').allInnerTexts()).map(r => r.split('\t')[1]).join(','), e.points.weeks.map(w => w.points).join(','));
  await tab(page, 'engine'); assert.match(await page.innerText('[data-engine-status]'), /no-validated-model[\s\S]*not shown/);
});

await t('6 · decisions: a recorded decision is hash-chained; the workspace file is saved locally with its history', async () => {
  await tab(page, 'history'); await page.fill('#dtext', 'Demonstration only'); await page.fill('#dby', 'Test'); await page.click('[data-record]');
  await page.waitForFunction(() => /1 record\(s\), chain intact/.test(document.querySelector('[data-chain]')?.innerText ?? ''));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-export]')]);
  const saved = JSON.parse(readFileSync(await dl.path(), 'utf8')); assert.equal(saved.history.length, 1); assert.equal(saved.classification, 'hypothetical'); assert.match(saved.history[0].hash, /^[0-9a-f]{64}$/);
});

await t('7 · private file: read in the browser only, labelled PRIVATE; an invalid file is refused', async () => {
  const {page: p2, c} = await open(DESK); const priv = structuredClone(WS); priv.classification = 'private'; delete priv.notice; priv.player.ref = 'LOCAL-TEST';
  const before = requests.length;
  await p2.setInputFiles('#file', {name: 'player.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(priv))}); await p2.waitForSelector('[data-player]');
  assert.match(await p2.innerText('#ws-mode'), /PRIVATE workspace — held in this browser tab only/);
  for (const v of ['calendar', 'scenarios', 'budget', 'points', 'history']) await tab(p2, v);
  const after = requests.slice(before).filter(r => !/\.(js|css|json)(\?|$)|\/workspace\/$|healthz/.test(r.url));
  assert.deepEqual(after, [], 'no request other than the page and its code'); assert.ok(requests.every(r => !r.body || !r.body.includes('LOCAL-TEST')), 'no workspace data in any request');
  const {page: p3, c: c3} = await open(DESK); const bad = structuredClone(WS); bad.player.currentRanking.rank = {value: 0}; 
  await p3.setInputFiles('#file', {name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad))}); await p3.waitForSelector('[data-load-error]');
  assert.match(await p3.innerText('[data-load-error]'), /Workspace refused/); await c.close(); await c3.close();
});

await t('8 · phone (iPhone 13): no horizontal overflow on any view', async () => {
  const {page: ph, c} = await open({...devices['iPhone 13']}, '?demo=1'); await ph.waitForSelector('[data-player]');
  for (const v of ['overview', 'calendar', 'scenarios', 'budget', 'points', 'engine', 'history']) { await tab(ph, v); const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, `${v}: ${over}px`); }
  await tab(ph, 'scenarios'); await ph.screenshot({path: join(out, 'workspace_scenarios_phone.png')}); await c.close();
});

const usd = v => `$${Math.round(v).toLocaleString('en-GB')}`;
const num = x => new RegExp(x.toFixed(1).replace('.', '\\.'));
await t('10 · walkthrough (GPT Work pilot, integrated): figures equal the reconciled ledger via the Finance engine; reserve $2,000 holds the early plan', async () => {
  const {page: p, c} = await open(DESK); await p.click('[data-open-walkthrough]'); await p.waitForSelector('[data-walkthrough]');
  assert.match(await p.innerText('#ws-mode'), /HYPOTHETICAL DEMONSTRATION/);
  for (const r of [1500, 2000]) {
    if (r === 2000) { await p.click('input[data-reserve][value="2000"]'); await p.waitForFunction(() => document.querySelector('input[data-reserve][value="2000"]').checked); }
    const w = evaluateWalkthrough(r);
    for (const k of ['early', 'preserve']) {
      const card = p.locator(`[data-plan="${k}"]`), e = w.plans[k];
      assert.equal(await card.locator('[data-low]').innerText(), usd(e.lowestCashAtCheck)); assert.equal(await card.locator('[data-cash]').innerText(), usd(e.expected.closingCash)); assert.equal(await card.locator('[data-points]').innerText(), e.expected.points.toFixed(1));
    }
  }
  assert.equal(await p.locator('[data-plan="early"] [data-cash]').innerText(), '$4,100'); assert.equal(await p.locator('[data-plan="preserve"] [data-cash]').innerText(), '$4,256');
  await p.click('[data-breakdown] summary'); assert.equal(await p.locator('[data-paths="preserve"] tbody tr').count(), 5);
  assert.match(await p.innerText('[data-breakdown]'), /LANOVA Finance engine \(finance-1\.1\)/);
  await p.screenshot({path: join(out, 'pilot_walkthrough_desktop.png'), fullPage: true});
  await p.click('[data-wtab="explorer"]'); await p.waitForSelector('[data-explorer-table]');
  const ex = evaluateExplorer(Pilot.demo).result; assert.equal(await p.locator('[data-explorer-table] tbody tr').count(), 9);
  assert.match(await p.innerText('[data-row="preserve-base"]'), num(ex.preserve.base.summary.points));
  await p.selectOption('[data-ex="surface"]', 'clay'); await p.waitForSelector('[data-explorer-table]');
  assert.match(await p.innerText('[data-row="immediate-base"]'), num(evaluateExplorer({...Pilot.demo, surface: 'clay'}).result.immediate.base.summary.points));
  await p.fill('[data-ex="reserve"]', '99999'); await p.press('[data-ex="reserve"]', 'Tab'); await p.waitForSelector('[data-ex-error]'); assert.match(await p.innerText('[data-ex-error]'), /reserve/);
  await p.click('[data-wtab="real"]'); await p.waitForSelector('[data-held]'); assert.equal(await p.locator('[data-held] tbody tr').count(), 6);
  assert.match(await p.innerText('[data-required]'), /reconciledProtectedUseLedger/); assert.match(await p.innerText('[data-real]'), /Eligibility hold for real player decisions/);
  await c.close();
});

await t('11 · walkthrough on iPhone 13: no horizontal overflow on the three pilot views', async () => {
  const {page: ph, c} = await open({...devices['iPhone 13']}, '?walkthrough=1'); await ph.waitForSelector('[data-walkthrough]');
  for (const v of ['walkthrough', 'explorer', 'real']) { await tab(ph, v); const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, `${v}: ${over}px`); }
  await tab(ph, 'walkthrough'); await ph.screenshot({path: join(out, 'pilot_walkthrough_phone.png')}); await c.close();
});

await t('9 · tennis page links to the workspace; no page error; no request to another site', async () => {
  const c = await browser.newContext(DESK); const ph = await c.newPage(); await ph.goto(`${BASE}/lanova/markets/tennis/`); await ph.click('[data-workspace]'); await ph.waitForSelector('[data-start]'); await c.close();
  assert.deepEqual(errors, []); assert.deepEqual(requests.filter(r => !r.url.startsWith(BASE) && !/fonts\.(googleapis|gstatic)\.com|lake-intelligence-production\.up\.railway\.app\/healthz/.test(r.url)), []);
});
await desk.close(); await browser.close(); server.close();
writeFileSync(join(out, 'tennis-workspace-e2e-results.json'), JSON.stringify({generatedAt: new Date().toISOString(), checks}, null, 2));
const failed = checks.filter(c => c.status === 'FAIL'); console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`); process.exit(failed.length ? 1 : 0);
