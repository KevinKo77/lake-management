/**
 * LANOVA Markets · Tennis — read-only interface (same product, same shell and styles as Markets football).
 * Public mode: data/tennis.json, checked against the SHA-256 of the publication manifest (fail closed), then passed
 * through the rights gate. Fixture mode (?fixtures=1): FICTIONAL test data only, with a permanent notice.
 * Descriptive only: no score, rating, valuation or forecast (the quantitative methodology is not validated yet).
 */
import {checkRegistry} from '../schema.js';
import {rankingHistory, recordBySurface, participation, editionResults, scoreText, ageOn, SURFACES} from './contracts.js';
import {publicView, availability} from './rights.js';

const root = document.getElementById('tn'), banner = document.getElementById('tn-mode');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const NA = '<span class="na">not available</span>', RESTRICTED = '<span class="na" data-restricted>withheld · rights pending</span>';
const COLORS = ['#2346a3', '#0b6b4e', '#b3541e', '#7a3fb0'];
const S = {ds: null, view: null, sources: null, registry: null, fixture: false};
const player = id => S.view.players.find(p => p.id === id);
const val = (dp, f = v => esc(v)) => (!dp ? NA : dp.availability === 'restricted' ? RESTRICTED : dp.value === null ? NA : f(dp.value));
const money = dp => val(dp, v => `${esc(dp.currency)} ${Number(v).toLocaleString('en-GB')}`);
const latestRank = id => rankingHistory(S.view, id).at(-1) ?? null;
const catName = c => ({'grand-slam': 'Grand Slam', 'tour-finals': 'Tour Finals', 'masters-1000': 'Masters 1000', 500: '500', 250: '250'}[c] ?? c);

function rankChart(ids) {
  const series = ids.map((id, k) => ({id, color: COLORS[k % COLORS.length], name: player(id).name, pts: rankingHistory(S.view, id)}));
  const dates = [...new Set(series.flatMap(s => s.pts.map(p => p.date)))].sort();
  if (!dates.length) return `<p class="muted" data-chart="empty">No ranking snapshot available.</p>`;
  const maxR = Math.max(10, ...series.flatMap(s => s.pts.map(p => p.rank))), W = 760, H = 260, L = 44, R = 12, T = 12, B = 36;
  const x = d => L + (dates.indexOf(d) * (W - L - R)) / Math.max(1, dates.length - 1), y = r => T + ((r - 1) * (H - T - B)) / Math.max(1, maxR - 1);
  const ticks = [1, Math.round(maxR / 2), maxR].filter((v, i, a) => a.indexOf(v) === i);
  const grid = ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('') + dates.map((d, i) => (i % 2 === 0 || i === dates.length - 1 ? `<text x="${x(d)}" y="${H - 12}" text-anchor="middle">${d.slice(0, 7)}</text>` : '')).join('');
  const lines = series.map(s => `<g class="series"><path d="${s.pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.rank).toFixed(1)}`).join('')}" stroke="${s.color}"/>${s.pts.map(p => `<circle cx="${x(p.date)}" cy="${y(p.rank)}" r="3.5" fill="${s.color}"><title>${esc(s.name)} · ${p.date} · rank ${p.rank} · ${p.points} pts</title></circle>`).join('')}</g>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Ranking by date" data-chart="rank"><g class="grid">${grid}</g>${lines}</svg>
    <div class="legend">${series.map((s, k) => `<span><i class="c${k % COLORS.length}"></i>${esc(s.name)}</span>`).join('')}<span class="small muted">Singles rank at each snapshot (1 = top). Snapshots only where the data have one.</span></div>`;
}

function overview() {
  const a = availability(S.view), cell = c => `${c.available ?? 0}${c.restricted ? ` · <span class="na">${c.restricted} withheld</span>` : ''}${c.unavailable ? ` · <span class="na">${c.unavailable} n/a</span>` : ''}`;
  return `<section class="case-section"><header class="sec-head"><div><span class="kind obs">Observed</span><h2>Tennis coverage</h2>
      <p class="muted" data-status>${S.view.players.length ? `${S.view.players.length} players · data as of ${esc(S.view.asOf)}` : esc(S.ds.reason ?? 'No tennis data published.')}</p></div></header>
    <div class="table-wrap"><table data-availability><thead><tr><th>Data</th><th>Shown</th></tr></thead><tbody>
      <tr><td>Players (identity)</td><td class="n" data-a="players">${a.players.shown}${a.players.withheld ? ` · <span class="na">${a.players.withheld} withheld</span>` : ''}</td></tr>
      <tr><td>Birth dates (age derived)</td><td class="n">${cell(a.birthDates)}</td></tr><tr><td>Sporting nationalities</td><td class="n">${cell(a.nationalities)}</td></tr>
      <tr><td>Prize money, year to date</td><td class="n">${cell(a.prizeMoneyYtd)}</td></tr><tr><td>Prize money, career</td><td class="n">${cell(a.prizeMoneyCareer)}</td></tr>
      <tr><td>Ranking snapshots (history)</td><td class="n">${cell(a.rankingSnapshots)}</td></tr><tr><td>Match results</td><td class="n" data-a="matches">${cell(a.matches)}</td></tr><tr><td>Tournaments</td><td class="n">${a.tournaments.available}</td></tr>
    </tbody></table></div>
    <p class="small muted">“Withheld”: the value exists in a source whose publication rights are not verified, so it is not shown. “n/a”: no source holds it. Nothing is estimated.</p>
    ${S.view.players.length ? `<h3>Top of the latest ranking</h3><ol class="small" data-top>${S.view.players.filter(p => latestRank(p.id)).sort((x, y) => latestRank(x.id).rank - latestRank(y.id).rank).slice(0, 5).map(p => `<li><a href="#player/${esc(p.id)}">${esc(p.name)}</a> — rank ${latestRank(p.id).rank}, ${latestRank(p.id).points} pts</li>`).join('')}</ol>` : ''}</section>`;
}

function directory(q = '', nat = 'all') {
  const nats = [...new Set(S.view.players.map(p => p.nationality?.availability === 'available' ? p.nationality.value : null).filter(Boolean))].sort();
  const rows = S.view.players.filter(p => (nat === 'all' || p.nationality?.value === nat) && (!q || [p.name, p.tourId].some(v => v?.toLowerCase().includes(q.toLowerCase()))))
    .sort((a, b) => (latestRank(a.id)?.rank ?? 1e9) - (latestRank(b.id)?.rank ?? 1e9) || a.name.localeCompare(b.name));
  return `<section class="case-section"><header class="sec-head"><div><h2>Players</h2><p class="muted">${S.view.players.length} players. Rank and points from the latest snapshot in the data.</p></div></header>
    <form class="mk-filters" onsubmit="return false"><label>Search<input id="q" type="search" value="${esc(q)}" placeholder="Name or tour id" autocomplete="off"></label>
      <label>Sporting nationality<select id="nat"><option value="all">All</option>${nats.map(n => `<option ${n === nat ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label></form>
    <p class="small muted" data-count="${rows.length}">${rows.length} player(s)</p>
    <div class="table-wrap"><table class="mk-dir"><thead><tr><th class="n">Rank</th><th>Player</th><th>Nat.</th><th class="n">Age</th><th class="n">Points</th><th>Prize money YTD</th></tr></thead><tbody>
    ${rows.map(p => { const r = latestRank(p.id); return `<tr data-player="${esc(p.id)}"><td class="n">${r?.rank ?? '—'}</td><td><a href="#player/${esc(p.id)}">${esc(p.name)}</a></td><td>${val(p.nationality)}</td><td class="n">${val(p.birthDate, v => ageOn(v, S.view.asOf))}</td><td class="n">${r?.points?.toLocaleString('en-GB') ?? '—'}</td><td>${money(p.prizeMoney?.ytd)}</td></tr>`; }).join('')}
    </tbody></table></div></section>`;
}

function profile(id) {
  const p = player(id); if (!p) return `<p class="notice warn">Unknown or withheld player.</p>`;
  const r = latestRank(id), rec = recordBySurface(S.view, id), part = participation(S.view, id), titles = part.filter(x => x.result === 'W').length;
  const row = (label, cell, dp) => `<tr><td>${label}</td><td>${cell}</td><td class="small muted">${dp?.source ? `${esc(dp.source.id)} — ${esc(dp.source.ref)} · ${esc(dp.period?.label)}` : esc(dp?.reason ?? '')}</td></tr>`;
  return `<section class="case-section" data-profile="${esc(id)}"><header class="sec-head"><div><span class="kind obs">Observed</span><h2>${esc(p.name)}</h2>
      <p class="muted">${esc(p.tour)} id <span class="mono">${esc(p.tourId)}</span> · LANOVA id <span class="mono">${esc(p.id)}</span>${p.wikidataQid ? ` · Wikidata ${esc(p.wikidataQid)}` : ''}</p></div>
      <div class="btn-row"><a class="btn btn-ghost small" href="#compare/${esc(id)}">Compare</a></div></header>
    <div class="tiles"><div><span>Rank (${esc(r?.date ?? '—')})</span><b data-f="rank">${r?.rank ?? '—'}</b><em>${r ? `${r.points.toLocaleString('en-GB')} pts` : 'no snapshot'}</em></div>
      <div><span>Age on ${esc(S.view.asOf)}</span><b data-f="age">${val(p.birthDate, v => ageOn(v, S.view.asOf))}</b><em>derived from the birth date</em></div>
      <div><span>Prize money YTD</span><b class="small-b" data-f="ytd">${money(p.prizeMoney?.ytd)}</b><em>gross official prize money</em></div>
      <div><span>Titles in the data</span><b data-f="titles">${titles}</b><em>${part.length} event(s) with results</em></div></div>
    <h3>Ranking history</h3>${rankChart([id])}
    <h3>Results by surface</h3><div class="table-wrap"><table data-surface><thead><tr><th>Surface</th><th class="n">Won</th><th class="n">Lost</th></tr></thead><tbody>${SURFACES.map(s => `<tr><td>${s}</td><td class="n">${rec[s].won}</td><td class="n">${rec[s].lost}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted">Counts of matches in the data (walkovers not counted as played). Not a rating.</p>
    <h3>Tournament participation</h3><div class="table-wrap"><table data-participation><thead><tr><th>Season</th><th>Tournament</th><th>Category</th><th>Surface</th><th>Result</th><th class="n">Won</th></tr></thead><tbody>
      ${part.map(x => `<tr><td>${x.season}</td><td><a href="#tournament/${esc(x.edition)}">${esc(x.name)}</a></td><td>${esc(catName(x.category))}</td><td>${esc(x.surface)}</td><td>${esc(x.result)}</td><td class="n">${x.won}</td></tr>`).join('') || `<tr><td colspan="6" class="muted">No result in the data.</td></tr>`}</tbody></table></div>
    <h3>Identity and financial data</h3><div class="table-wrap"><table data-facts><tbody>
      ${row('Birth date', val(p.birthDate), p.birthDate)}${row('Sporting nationality', val(p.nationality), p.nationality)}${row('Prize money, year to date', money(p.prizeMoney?.ytd), p.prizeMoney?.ytd)}${row('Prize money, career', money(p.prizeMoney?.career), p.prizeMoney?.career)}
    </tbody></table></div><p class="small muted">Prize money is gross official prize money as published (before tax and expenses): not income, not a valuation.</p></section>`;
}

function compare(ids) {
  ids = ids.filter(id => player(id)).slice(0, 4);
  const opts = sel => `<option value="">— add a player —</option>${S.view.players.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}`;
  const line = (label, f) => `<tr><td>${label}</td>${ids.map(id => `<td class="n">${f(player(id))}</td>`).join('')}</tr>`;
  return `<section class="case-section"><header class="sec-head"><div><h2>Compare players</h2><p class="muted">Up to four players, from the same data and the same snapshot dates. Descriptive figures only.</p></div></header>
    <div class="mk-compare-pick">${[0, 1, 2, 3].map(i => `<select data-slot="${i}" aria-label="Player ${i + 1}">${opts(ids[i])}</select>`).join('')}</div>
    ${ids.length < 2 ? '<p class="muted mk-gap">Choose at least two players.</p>' : `<div class="table-wrap mk-gap"><table data-compare><thead><tr><th>Measure</th>${ids.map(id => `<th>${esc(player(id).name)}</th>`).join('')}</tr></thead><tbody>
      ${line('Latest rank', p => latestRank(p.id)?.rank ?? '—')}${line('Ranking points', p => latestRank(p.id)?.points?.toLocaleString('en-GB') ?? '—')}${line('Best rank in the data', p => Math.min(...rankingHistory(S.view, p.id).map(x => x.rank)) || '—')}
      ${line('Age', p => val(p.birthDate, v => ageOn(v, S.view.asOf)))}${line('Prize money YTD', p => money(p.prizeMoney?.ytd))}${line('Prize money career', p => money(p.prizeMoney?.career))}
      ${SURFACES.filter(s => ids.some(id => { const r = recordBySurface(S.view, id)[s]; return r.won + r.lost; })).map(s => line(`Won–lost on ${s}`, p => { const r = recordBySurface(S.view, p.id)[s]; return `${r.won}–${r.lost}`; })).join('')}
      ${line('Titles in the data', p => participation(S.view, p.id).filter(x => x.result === 'W').length)}
    </tbody></table></div><h3>Ranking history</h3>${rankChart(ids)}`}</section>`;
}

function tournaments(sel = null) {
  const eds = S.view.tournaments.flatMap(t => t.editions.map(e => ({...e, t}))).sort((a, b) => b.start.localeCompare(a.start)), e = eds.find(x => x.id === sel) ?? null;
  const name = id => player(id)?.name ?? 'withheld';
  return `<section class="case-section"><header class="sec-head"><div><h2>Tournaments</h2><p class="muted">${S.view.tournaments.length} tournament(s), ${eds.length} edition(s). Results by round from the matches in the data; a missing match stays missing.</p></div></header>
    <div class="table-wrap"><table data-tournaments><thead><tr><th>Edition</th><th>Category</th><th>Surface</th><th>Dates</th><th>Prize money</th></tr></thead><tbody>
    ${eds.map(x => `<tr data-edition="${esc(x.id)}"><td><a href="#tournament/${esc(x.id)}">${esc(x.t.name)} ${x.season}</a></td><td>${esc(catName(x.t.category))}</td><td>${esc(x.surface)}${x.indoor ? ' (indoor)' : ''}</td><td>${esc(x.start)} → ${esc(x.end)}</td><td>${money(x.prizeMoney)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No tournament in the data.</td></tr>'}</tbody></table></div>
    ${e ? `<h3 data-edition-view="${esc(e.id)}">${esc(e.t.name)} ${e.season} · ${esc(e.surface)} · best of ${e.bestOf}</h3>
      ${editionResults(S.view, e.id).map(r => `<h4>${esc(r.round)}</h4><ul class="small">${r.matches.map(m => `<li><a href="#player/${esc(m.winner)}">${esc(name(m.winner))}</a> d. <a href="#player/${esc(m.loser)}">${esc(name(m.loser))}</a> ${esc(scoreText(m))}</li>`).join('')}</ul>`).join('') || '<p class="muted">No result in the data.</p>'}` : ''}</section>`;
}

function sourcesView() {
  return `<section class="case-section"><header class="sec-head"><div><h2>Tennis sources and rights</h2><p class="muted">${esc(S.registry.note)}</p></div></header>
    <div class="table-wrap"><table data-registry><thead><tr><th>Source</th><th>Rights</th><th>Conditions</th></tr></thead><tbody>
    ${S.registry.sources.map(s => `<tr data-source="${esc(s.id)}"><td>${esc(s.name)}<br><span class="small muted">${esc(s.content)}</span></td><td><span class="tag-n">${esc(s.rights.status)}</span></td><td class="small">${esc(s.rights.conditions ?? '')}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function render() {
  const h = location.hash.slice(1) || 'overview', cut = h.indexOf('/'), view = cut < 0 ? h : h.slice(0, cut), arg = cut < 0 ? undefined : decodeURIComponent(h.slice(cut + 1));
  const tab = view === 'player' ? 'players' : view === 'tournament' ? 'tournaments' : view;
  document.querySelectorAll('[data-tab]').forEach(a => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  root.innerHTML = view === 'players' ? directory() : view === 'player' ? profile(arg) : view === 'compare' ? compare((arg ?? '').split(',').filter(Boolean)) : view === 'tournaments' ? tournaments() : view === 'tournament' ? tournaments(arg) : view === 'sources' ? sourcesView() : overview();
  if (view !== 'overview') root.scrollIntoView({block: 'start'});
}
root.addEventListener('input', e => { if (e.target.id === 'q') { const n = document.getElementById('nat').value, pos = e.target.selectionStart; root.innerHTML = directory(e.target.value, n); const q = document.getElementById('q'); q.focus(); q.setSelectionRange(pos, pos); } });
root.addEventListener('change', e => {
  if (e.target.id === 'nat') root.innerHTML = directory(document.getElementById('q').value, e.target.value);
  if (e.target.matches('[data-slot]')) location.hash = `compare/${[...root.querySelectorAll('[data-slot]')].map(s => s.value).filter(Boolean).join(',')}`;
});
addEventListener('hashchange', render);

const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const getBytes = f => fetch(f, {cache: 'no-cache'}).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.arrayBuffer(); });
const json = b => JSON.parse(new TextDecoder().decode(b));
S.fixture = new URLSearchParams(location.search).get('fixtures') === '1';
const load = S.fixture
  ? Promise.all(['../../../tests/fixtures/tennis/dataset.json', '../../../tests/fixtures/tennis/source-registry.json'].map(f => getBytes(f).then(json))).then(([ds, reg]) => { if (ds.fixture !== true) throw new Error('fixture mode accepts fictional fixtures only'); return [ds, reg]; })
  : getBytes('publication-manifest.json').then(json).then(async m => {
    if (m.defaultDecision !== 'DENY' || !m.artifacts) throw new Error('publication manifest invalid');
    if (!globalThis.crypto?.subtle) throw new Error('integrity cannot be verified in this browser (no Web Crypto)');
    return Promise.all([['data/tennis.json', 'lanova/markets/tennis/data/tennis.json'], ['source-registry.json', 'lanova/markets/tennis/source-registry.json']].map(([f, k]) => getBytes(f).then(async b => {
      if (hex(await crypto.subtle.digest('SHA-256', b)) !== m.artifacts[k]) throw new Error(`${f}: not the approved version`); const o = json(b); if (o.fixture) throw new Error('fixture data refused in public mode'); return o;
    })));
  });
load.then(([ds, reg]) => {
  S.registry = reg; S.sources = checkRegistry(reg); S.ds = ds; S.view = publicView(ds, S.sources).view;
  if (S.fixture) { banner.hidden = false; banner.textContent = `${ds.notice}. Development fixtures: nothing here is real.`; }
  render();
}).catch(e => { root.innerHTML = `<p class="notice warn" role="alert">Tennis data could not be loaded (${esc(e.message)}).</p>`; });
