/**
 * LANOVA Markets V1 (/lanova/markets/) in Chromium: desktop 1440×900, then iPhone 13 (touch).
 * Every figure shown is compared with lanova/markets/data/*. Usage: node tests/markets-e2e.mjs [out dir]
 */
import http from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync, mkdirSync, writeFileSync, statSync} from 'node:fs';
import {join, resolve, extname, normalize} from 'node:path';
import assert from 'node:assert/strict';

const {chromium, devices} = createRequire(import.meta.url)('playwright');
const out = resolve(process.argv[2] ?? 'outputs/markets'); mkdirSync(out, {recursive: true});
const ROOT = resolve('.'), TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json'};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(ROOT, p));
  try { if (!f.startsWith(ROOT) || !statSync(f).isFile()) throw 0; res.writeHead(200, {'content-type': TYPES[extname(f)] ?? 'application/octet-stream'}); res.end(readFileSync(f)); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`, URL0 = `${BASE}/lanova/markets/`;
const J = f => JSON.parse(readFileSync(`lanova/markets/data/${f}`, 'utf8')), CL = J('clubs.cc-by-sa.json'), ST = J('standings.cc-by-sa.json'), COV = J('coverage.json'), REG = J('source-registry.json');
const checks = [], errors = [], offsite = [];
const t = async (name, fn) => { try { await fn(); checks.push({name, status: 'PASS'}); console.log('PASS', name); } catch (e) { checks.push({name, status: 'FAIL', error: String(e.message).split('\n').slice(0, 5).join(' | ')}); console.log('FAIL', name, '\n  ', String(e.message).split('\n').slice(0, 5).join('\n   ')); } };
const browser = await chromium.launch();
async function open(opts, hash = 'overview') {
  const c = await browser.newContext({...opts, reducedMotion: 'reduce', acceptDownloads: true});
  await c.route(/fonts\.(googleapis|gstatic)\.com|railway\.app/, r => r.abort());
  const page = await c.newPage(); page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('request', r => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:') && !/fonts\.(googleapis|gstatic)\.com|lake-intelligence-production\.up\.railway\.app/.test(u)) offsite.push(u); });
  await page.goto(`${URL0}#${hash}`); await page.waitForSelector('#mk section'); return {c, page};
}
const go = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForFunction(h => location.hash === `#${h}` && document.querySelector('#mk section'), hash); };
const {page, c: desk} = await open({viewport: {width: 1440, height: 900}});

await t('1 · overview: six competitions with counts equal to the data; financial coverage 0; noindex preview', async () => {
  assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex, nofollow');
  for (const c of COV.competitions) {
    const card = page.locator(`[data-comp="${c.competition}"]`); const txt = await card.innerText();
    assert.match(txt, new RegExp(`CLUBS\\s*${c.clubs}`, 'i')); assert.match(txt, new RegExp(`${c.current.matchesPlayed}\\s*/${c.current.matchesExpected}`));
    assert.equal(await card.locator('[data-fin-coverage]').innerText(), `0/${c.clubs}`);
  }
  const n = st => REG.sources.filter(s => s.rights.status === st).length;
  assert.match(await page.innerText('[data-source-status]'), new RegExp(`${n('verified')} verified · ${n('pending-review')} pending review · ${n('blocked')} blocked · ${n('excluded')} excluded`));
  assert.equal(await page.locator('[data-comp]').count(), 6); assert.equal(await page.locator('[data-availability]').count(), 3);
  await page.screenshot({path: join(out, 'markets_overview_desktop.png'), fullPage: true});
});

await t('2 · directory: 124 clubs; search and competition filter; positions equal the computed table', async () => {
  await go(page, 'clubs'); assert.equal(Number(await page.getAttribute('[data-count]', 'data-count')), 124);
  for (const [c, k] of [['it-serie-a', 20], ['en-championship', 24], ['de-bundesliga', 18]]) { await page.selectOption('#comp', c); assert.equal(await page.locator('tr[data-club]').count(), k, c); }
  await page.selectOption('#comp', 'all');
  await page.fill('#q', 'arsenal'); assert.equal(await page.locator('tr[data-club]').count(), 1);
  await page.fill('#q', ''); await page.selectOption('#comp', 'es-laliga-2'); assert.equal(await page.locator('tr[data-club]').count(), 22);
  await page.selectOption('#comp', 'en-premier-league');
  const tbl = ST.tables.find(x => x.competition === 'en-premier-league' && x.season === CL.season);
  const first = await page.locator('tr[data-club]').first().locator('td').allInnerTexts(); const top = tbl.rows[0];
  assert.equal(first[0], CL.clubs.find(c => c.id === top.club).name); assert.equal(first[2], String(top.position)); assert.equal(first[3], String(top.points));
  assert.ok((await page.locator('tr[data-club] td.na-cell').allInnerTexts()).every(x => /not available/.test(x)));
});

await t('3 · club profile (Málaga CF): position, history chart and table from the data; seven financial metrics "not available" with pending sources', async () => {
  await go(page, 'club/es-malaga-cf'); const r = ST.tables.find(x => x.competition === 'es-laliga' && x.season === CL.season).rows.find(x => x.club === 'es-malaga-cf');
  assert.equal(await page.innerText('[data-f="position"]'), String(r.position));
  const hist = ST.tables.filter(x => x.rows.some(y => y.club === 'es-malaga-cf'));
  assert.equal(await page.locator('svg.chart circle').count(), hist.length);
  const fin = page.locator('[data-financial] tr[data-metric]'); assert.equal(await fin.count(), 7);
  for (const txt of await fin.allInnerTexts()) { assert.match(txt, /not available/); assert.match(txt, /cuentas anuales/); }
  const facts = await page.innerText('[data-profile]'); assert.match(facts, /Q8857/); assert.match(facts, /OpenFootballBase-Data release data-1\.24\.6/); assert.match(facts, /rights verified/);
  await page.screenshot({path: join(out, 'markets_profile_desktop.png'), fullPage: true});
});

await t('4 · export: the club context downloads, validates and contains no financial value', async () => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('[data-export="es-malaga-cf"]')]);
  const ctx = JSON.parse(readFileSync(await d.path(), 'utf8'));
  assert.equal(ctx.schema, 'lanova-market-club-context-v1'); assert.equal(ctx.club.id, 'es-malaga-cf');
  assert.ok(Object.values(ctx.financial.metrics).every(m => m.value === null && m.nature === 'UNAVAILABLE'));
});

await t('5 · compare: three clubs from two countries; table and overlaid history; caveat on comparability', async () => {
  await go(page, 'compare/en-arsenal,es-fc-barcelona,es-malaga-cf');
  const head = await page.locator('[data-compare] thead').innerText(); assert.match(head, /Arsenal[\s\S]*FC Barcelona[\s\S]*Málaga CF/);
  assert.equal(await page.locator('.legend i').count(), 3); assert.match(await page.innerText('#mk'), /not directly comparable/);
  assert.match(await page.locator('[data-compare]').innerText(), /Revenue \(turnover\)[\s\S]*not available/);
  await page.screenshot({path: join(out, 'markets_compare_desktop.png'), fullPage: true});
});

await t('6 · history: Premier League 2023/24 table, incomplete and unavailable seasons labelled', async () => {
  await go(page, 'tables/en-premier-league,2023/24');
  assert.equal(await page.getAttribute('[data-table-status]', 'data-table-status'), 'complete');
  const rows = await page.locator('[data-table] tbody tr').evaluateAll(trs => trs.slice(0, 3).map(tr => [...tr.cells].map(td => td.innerText.trim())));
  assert.deepEqual(rows.map(r => [r[1], r[9]]), [['Manchester City', '91'], ['Arsenal', '89'], ['Liverpool', '82']]);
  await go(page, 'tables/es-laliga-2,2024/25'); assert.equal(await page.getAttribute('[data-table-status]', 'data-table-status'), 'incomplete-source'); assert.match(await page.innerText('#mk'), /not a final table/);
  await go(page, 'tables/es-laliga-2,2026/27'); assert.equal(await page.getAttribute('[data-table-status]', 'data-table-status'), 'unavailable');
});

await t('7 · feed and sources: empty feed with admission rules; registry lists all sources with rights status', async () => {
  await go(page, 'feed'); assert.match(await page.innerText('[data-feed-status]'), /does not scrape/); assert.match(await page.innerText('#mk'), /0 item\(s\)/);
  await go(page, 'sources'); assert.equal(await page.locator('[data-registry] tr[data-source]').count(), REG.sources.length);
  assert.match(await page.locator('tr[data-source="transfermarkt"]').innerText(), /excluded/); assert.match(await page.locator('tr[data-source="companies-house-uk"]').innerText(), /pending-review/);
});

await t('8 · phone (iPhone 13, touch): no horizontal overflow on any view; tabs and links usable by tap', async () => {
  const {page: ph, c} = await open({...devices['iPhone 13']});
  for (const h of ['overview', 'clubs', 'club/en-liverpool', 'compare/en-liverpool,es-real-madrid-cf', 'tables/es-laliga,2025/26', 'feed', 'sources', 'club/it-juventus', 'tables/en-championship,2012/13', 'tables/it-serie-a,2012/13', 'compare/it-juventus,de-bayern-munich']) {
    await go(ph, h); const over = await ph.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(over <= 1, `${h}: ${over}px`);
  }
  await go(ph, 'overview'); await ph.locator('[data-tab="clubs"]').tap(); await ph.waitForSelector('tr[data-club]'); await ph.locator('tr[data-club] a').first().tap();
  await ph.waitForSelector('[data-profile]'); await ph.screenshot({path: join(out, 'markets_profile_phone.png')});
  await go(ph, 'overview'); await ph.screenshot({path: join(out, 'markets_overview_phone.png')});
  await c.close();
});

await t('8b · Serie A, Championship, Bundesliga: verified deductions and external check shown; cross-league profile and comparison', async () => {
  await go(page, 'tables/it-serie-a,2012/13'); assert.equal(await page.getAttribute('[data-table-status]', 'data-table-status'), 'complete');
  assert.equal(await page.locator('[data-table] sup').count(), 4); assert.match(await page.innerText('[data-crosscheck]'), /agrees \(20\/20/);
  const siena = await page.locator('[data-table] tbody tr', {hasText: 'Siena'}).innerText(); assert.match(siena, /30-6$/);
  await go(page, 'tables/en-championship,2016/17'); assert.equal(await page.getAttribute('[data-table-status]', 'data-table-status'), 'complete'); assert.match(await page.innerText('[data-table-status]'), /second source/);
  assert.match(await page.innerText('[data-table] tbody tr:first-child'), /Newcastle United[\s\S]*94$/);
  await go(page, 'tables/en-championship,2013/14'); assert.match(await page.innerText('[data-movements]'), /Wigan Athletic F\.C\. \(en-premier-league \(relegated\)\)/);
  await go(page, 'club/de-bayern-munich'); const prof = await page.innerText('[data-profile]'); assert.match(prof, /Q15789/); assert.match(prof, /Squad/);
  assert.equal(/Official name/.test(prof), !!CL.clubs.find(c => c.id === 'de-bayern-munich').officialName, 'official name row only when Wikidata gives one');
  const named = CL.clubs.find(c => c.competition === 'de-bundesliga' && c.officialName); await go(page, `club/${named.id}`); assert.ok((await page.innerText('[data-profile]')).includes(named.officialName));
  assert.equal(await page.locator('[data-financial] tr[data-metric]').count(), 7);
  await go(page, 'compare/it-juventus,de-bayern-munich,en-arsenal'); assert.match(await page.locator('[data-compare] thead').innerText(), /Juventus[\s\S]*Bayern[\s\S]*Arsenal/);
  await page.screenshot({path: join(out, 'markets_compare_6leagues_desktop.png'), fullPage: true});
});

await t('9 · integrity: a data file that differs from the publication policy is refused in the browser — nothing is shown', async () => {
  const c = await browser.newContext({viewport: {width: 1440, height: 900}});
  await c.route(/fonts\.(googleapis|gstatic)\.com|railway\.app/, r => r.abort());
  await c.route(/\/lanova\/markets\/data\/standings\.cc-by-sa\.json$/, async r => { const res = await r.fetch(); const b = (await res.text()).replace('"points": 91', '"points": 94'); await r.fulfill({response: res, body: b}); });
  const ph = await c.newPage(); await ph.goto(`${URL0}#overview`);
  await ph.waitForSelector('[role="alert"]'); assert.match(await ph.innerText('[role="alert"]'), /standings\.cc-by-sa\.json: not the approved version/);
  assert.equal(await ph.locator('[data-comp]').count(), 0); await c.close();
});

await t('10 · no page error and no request to any other site', async () => { assert.deepEqual(errors, []); assert.deepEqual(offsite, []); });
await desk.close(); await browser.close(); server.close();
writeFileSync(join(out, 'markets-e2e-results.json'), JSON.stringify({generatedAt: new Date().toISOString(), checks}, null, 2));
const failed = checks.filter(c => c.status === 'FAIL'); console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`); process.exit(failed.length ? 1 : 0);
