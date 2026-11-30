/**
 * LANOVA Markets · Tennis (/lanova/markets/tennis/) in Chromium: desktop 1440×900, then iPhone 13 (touch).
 * Public mode (no published tennis data, rights pending) and fixture mode (?fixtures=1, FICTIONAL data); every figure
 * shown is compared with the files. Usage: node tests/tennis-e2e.mjs [out dir]
 */
import http from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync, mkdirSync, writeFileSync, statSync} from 'node:fs';
import {join, resolve, extname, normalize} from 'node:path';
import assert from 'node:assert/strict';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const out = resolve(process.argv[2] ?? 'outputs/tennis'); mkdirSync(out, {recursive: true});
const ROOT = resolve('.'), TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json'};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(ROOT, p));
  try { if (!f.startsWith(ROOT) || !statSync(f).isFile()) throw 0; res.writeHead(200, {'content-type': TYPES[extname(f)] ?? 'application/octet-stream'}); res.end(readFileSync(f)); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`, URL0 = `${BASE}/lanova/markets/tennis/`;
const FX = JSON.parse(readFileSync('tests/fixtures/tennis/dataset.json', 'utf8')), PUB = JSON.parse(readFileSync('lanova/markets/tennis/data/tennis.json', 'utf8'));
const checks = [], errors = [], offsite = [];
const t = async (name, fn) => { try { await fn(); checks.push({name, status: 'PASS'}); console.log('PASS', name); } catch (e) { checks.push({name, status: 'FAIL', error: String(e.message).split('\n').slice(0, 5).join(' | ')}); console.log('FAIL', name, '\n  ', String(e.message).split('\n').slice(0, 5).join('\n   ')); } };
const browser = await chromium.launch();
async function open(opts, query = '', hash = 'overview') {
  const c = await browser.newContext({...opts, reducedMotion: 'reduce'});
  await c.route(/fonts\.(googleapis|gstatic)\.com|railway\.app/, r => r.abort());
  const page = await c.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('request', r => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('data:') && !/fonts\.(googleapis|gstatic)\.com|lake-intelligence-production\.up\.railway\.app/.test(u)) offsite.push(u); });
  await page.goto(`${URL0}${query}#${hash}`); await page.waitForSelector('#tn section, #tn [role="alert"]'); return {c, page};
}
const go = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForFunction(h => location.hash === `#${h}` && document.querySelector('#tn section'), hash); };
const DESK = {viewport: {width: 1440, height: 900}};

await t('1 · public mode: no tennis value published; the rights reason and the pending sources are shown; noindex', async () => {
  const {page, c} = await open(DESK);
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow');
  assert.equal(PUB.players.length, 0); assert.match(await page.innerText('[data-status]'), /No tennis source has verified publication rights/);
  assert.equal(await page.innerText('[data-a="players"]'), '0'); assert.equal(await page.isHidden('#tn-mode'), true);
  await go(page, 'sources'); for (const id of PUB.pendingSources) assert.match(await page.innerText(`[data-source="${id}"]`), /pending-review/);
  await page.screenshot({path: join(out, 'tennis_public_desktop.png'), fullPage: true}); await c.close();
});

await t('2 · public mode refuses a tennis file that differs from the publication manifest, and fixture data', async () => {
  for (const body of [s => s.replace('"players": []', '"players": [{"id":"x"}]'), s => s.replace('{', '{"fixture": true,')]) {
    const c = await browser.newContext(DESK); await c.route(/fonts\.(googleapis|gstatic)\.com|railway\.app/, r => r.abort());
    await c.route(/\/lanova\/markets\/tennis\/data\/tennis\.json$/, async r => { const res = await r.fetch(); await r.fulfill({response: res, body: body(await res.text())}); });
    const ph = await c.newPage(); await ph.goto(`${URL0}#players`); await ph.waitForSelector('[role="alert"]');
    assert.match(await ph.innerText('[role="alert"]'), /not the approved version/); assert.equal(await ph.locator('tr[data-player]').count(), 0); await c.close();
  }
});

const {page, c: desk} = await open(DESK, '?fixtures=1');
const shown = FX.players.filter(p => p.identity.source.id === 'lanova-tennis-fixtures');
const latest = id => { const r = FX.rankings.at(-1).entries.find(e => e.player === id); return r; };

await t('3 · fixture mode: permanent FICTIONAL notice; availability counts equal the fixture data after the rights gate', async () => {
  assert.match(await page.innerText('#tn-mode'), /FICTIONAL TEST DATA/);
  assert.equal(await page.innerText('[data-a="players"]'), `${shown.length} · ${FX.players.length - shown.length} withheld`);
  const matches = FX.matches.filter(m => shown.some(p => p.id === m.winner) && shown.some(p => p.id === m.loser)).length;
  assert.equal(await page.innerText('[data-a="matches"]'), String(matches));
  await page.screenshot({path: join(out, 'tennis_fixture_overview_desktop.png'), fullPage: true});
});

await t('4 · players: directory sorted by latest rank, filter by nationality, a restricted player never appears', async () => {
  await go(page, 'players'); const ids = await page.locator('tr[data-player]').evaluateAll(rs => rs.map(r => r.dataset.player));
  assert.deepEqual(ids, shown.slice().sort((a, b) => latest(a.id).rank - latest(b.id).rank).map(p => p.id));
  assert.ok(!(await page.innerText('#tn')).includes(FX.players.find(p => p.identity.source.id !== 'lanova-tennis-fixtures').name));
  await page.selectOption('#nat', 'AAA'); const n = await page.locator('tr[data-player]').count();
  assert.equal(n, shown.filter(p => p.nationality.value === 'AAA' && p.nationality.source.id === 'lanova-tennis-fixtures').length);
});

await t('5 · profile: rank, age, prize money and titles equal the data; a withheld value and an unavailable value say so', async () => {
  const p = shown[0]; await go(page, `player/${p.id}`);
  assert.equal(await page.innerText('[data-f="rank"]'), String(latest(p.id).rank));
  assert.match(await page.innerText('[data-f="ytd"]'), new RegExp(p.prizeMoney.ytd.value.toLocaleString('en-GB')));
  const titles = new Set(FX.matches.filter(m => m.round === 'F' && m.winner === p.id && FX.players.find(x => x.id === m.loser).identity.source.id === 'lanova-tennis-fixtures').map(m => m.edition)).size;
  assert.equal(await page.innerText('[data-f="titles"]'), String(titles));
  assert.equal(await page.locator('[data-chart="rank"] circle').count(), FX.rankings.filter(r => r.entries.some(e => e.player === p.id)).length);
  const restricted = shown.find(x => x.nationality.source.id !== 'lanova-tennis-fixtures'); await go(page, `player/${restricted.id}`);
  assert.match(await page.innerText('[data-facts]'), /withheld · rights pending/); assert.ok(!(await page.innerText('#tn')).includes(restricted.nationality.value + '\t'));
  const noBirth = shown.find(x => x.birthDate.value === null); await go(page, `player/${noBirth.id}`); assert.match(await page.innerText('[data-f="age"]'), /not available/i);
});

await t('6 · compare and tournaments: two players side by side; an edition shows its results by round', async () => {
  await go(page, `compare/${shown[0].id},${shown[1].id}`); assert.equal(await page.locator('[data-compare] th').count(), 3);
  assert.equal(await page.locator('[data-chart="rank"] path').count(), 2);
  const e = FX.tournaments[2].editions[1]; await go(page, `tournament/${e.id}`);
  assert.match(await page.innerText(`[data-edition-view="${e.id}"]`), /best of 5/);
  assert.match(await page.innerText('#tn'), /F\n/); await page.screenshot({path: join(out, 'tennis_fixture_tournament_desktop.png'), fullPage: true});
});

await t('7 · phone (iPhone 13, touch): no horizontal overflow on any view; navigation by tap', async () => {
  const {page: ph, c} = await open({...devices['iPhone 13']}, '?fixtures=1');
  for (const h of ['overview', 'players', `player/${shown[0].id}`, `compare/${shown[0].id},${shown[1].id}`, 'tournaments', `tournament/${FX.tournaments[0].editions[0].id}`, 'sources']) {
    await go(ph, h); const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, `${h}: ${over}px`);
  }
  await go(ph, 'overview'); await ph.locator('[data-tab="players"]').tap(); await ph.waitForSelector('tr[data-player]'); await ph.locator('tr[data-player] a').first().tap();
  await ph.waitForSelector('[data-profile]'); await ph.screenshot({path: join(out, 'tennis_fixture_profile_phone.png')}); await c.close();
});

await t('8 · football Markets links to Tennis (one product)', async () => {
  const c = await browser.newContext(DESK); const ph = await c.newPage(); await ph.goto(`${BASE}/lanova/markets/`);
  await ph.click('[data-sport="tennis"]'); await ph.waitForSelector('#tn section'); assert.match(ph.url(), /\/lanova\/markets\/tennis\/$/); await c.close();
});

await t('9 · no page error and no request to any other site', async () => { assert.deepEqual(errors, []); assert.deepEqual(offsite, []); });
await desk.close(); await browser.close(); server.close();
writeFileSync(join(out, 'tennis-e2e-results.json'), JSON.stringify({generatedAt: new Date().toISOString(), checks}, null, 2));
const failed = checks.filter(c => c.status === 'FAIL'); console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`); process.exit(failed.length ? 1 : 0);
