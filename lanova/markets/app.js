/**
 * LANOVA Markets V1 — public, read-only interface. Display only: every figure comes from the versioned files in
 * ./data/ (built by scripts/markets/build_markets.mjs and checked by scripts/markets/check_markets.mjs). Nothing is
 * estimated or simulated here; unavailable data are shown as unavailable.
 */
import {clubContext, validateContext} from './contract.js';
import {checkRegistry} from './schema.js';

const root = document.getElementById('mk');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = n => (n === null || n === undefined ? '<span class="na">not available</span>' : esc(Number(n).toLocaleString('en-GB')));
const S = {clubs: null, standings: null, financials: null, feed: null, coverage: null, registry: null, comps: null, sources: null};
const COLORS = ['#2346a3', '#0b6b4e', '#b3541e', '#7a3fb0'];
const compName = id => S.comps.find(c => c.id === id)?.name ?? id;
const club = id => S.clubs.clubs.find(c => c.id === id);
const CURRENT = () => S.clubs.season;
const tableOf = (comp, season) => S.standings.tables.find(t => t.competition === comp && t.season === season);
const rowOf = (id, season = CURRENT()) => { const c = club(id), t = c && tableOf(c.competition, season); return t?.rows.find(r => r.club === id) ?? null; };
const tag = (n, label = n) => `<span class="tag-n ${esc(n)}">${esc(String(label).toLowerCase())}</span>`;
const statusTag = s => `<span class="tag-n status-${esc(s)}">${esc(s.replace(/-/g, ' '))}</span>`;
const srcName = id => S.sources.get(id)?.name ?? id;
const provLine = dp => (dp?.nature === 'UNAVAILABLE' ? `${esc(dp.reason)}${dp.pendingSources?.length ? ` · pending: ${dp.pendingSources.map(srcName).map(esc).join('; ')}` : ''}`
  : `${esc(srcName(dp.source.id))} — ${esc(dp.source.ref)} · period ${esc(dp.period.label)} · read ${esc(dp.updated.read)} · rights ${esc(dp.rights?.status)} (${esc(dp.rights?.licence)})${dp.method ? ` · method: ${esc(dp.method)}` : ''}`);

/* ------------------------------------------------------------------ chart: league position by season (inline SVG) */
function historyChart(ids) {
  const seasons = [...new Set(S.standings.tables.map(t => t.season))].sort();
  const series = ids.map((id, k) => ({id, color: COLORS[k % COLORS.length], name: club(id).name,
    pts: seasons.map(s => { const t = S.standings.tables.filter(x => x.season === s && x.status !== 'unavailable').find(x => x.rows.some(r => r.club === id)); const r = t?.rows.find(x => x.club === id);
      return r ? {season: s, y: (S.comps.find(c => c.id === t.competition).tier - 1) * 20 + r.position, pos: r.position, comp: t.competition, status: t.status} : null; })}));
  const tier2 = Math.max(0, ...S.comps.filter(c => c.tier === 2).map(c => c.clubs)), W = 760, H = 300, L = 44, R = 12, T = 12, B = 40, maxY = 20 + tier2, x = i => L + (i * (W - L - R)) / Math.max(1, seasons.length - 1), y = v => T + ((v - 1) * (H - T - B)) / (maxY - 1);
  const grid = [1, 5, 10, 15].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('') +
    `<line x1="${L}" x2="${W - R}" y1="${y(20.5)}" y2="${y(20.5)}" stroke-dasharray="4 4"/><text x="${L - 6}" y="${y(20) + 4}" text-anchor="end">20</text><text x="${L - 6}" y="${y(22.5) + 4}" text-anchor="end">T2·1</text><text x="${L - 6}" y="${y(maxY) + 4}" text-anchor="end">T2·${tier2}</text>` +
    seasons.map((s, i) => (i % 2 === 0 || i === seasons.length - 1 ? `<text x="${x(i)}" y="${H - 14}" text-anchor="middle">${s.slice(2)}</text>` : '')).join('');
  const lines = series.map(se => { let d = '', pen = false; se.pts.forEach((p, i) => { if (!p) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`; pen = true; });
    return `<g class="series"><path d="${d}" stroke="${se.color}"/>${se.pts.map((p, i) => (p ? `<circle cx="${x(i)}" cy="${y(p.y)}" r="${p.status === 'complete' ? 3.5 : 3}" fill="${p.status === 'complete' ? se.color : '#fff'}" stroke="${se.color}"><title>${esc(se.name)} · ${esc(p.season)} · ${esc(compName(p.comp))} · position ${p.pos} (${esc(p.status.replace(/-/g, ' '))})</title></circle>` : '')).join('')}</g>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="League position by season"><g class="grid">${grid}</g>${lines}</svg>
    <div class="legend">${series.map((s, k) => `<span><i class="c${k % COLORS.length}"></i>${esc(s.name)}</span>`).join('')}<span class="small muted">Position computed from results (1 = top). Below the dashed line: second tier (${S.comps.filter(c => c.tier === 2).map(c => esc(c.name)).join(', ')}). Hollow points: incomplete or in-progress season. Gaps: no data.</span></div>`;
}

/* ------------------------------------------------------------------ views */
function overview() {
  const cov = S.coverage, srcCount = st => S.registry.sources.filter(s => s.rights.status === st).length;
  return `<section class="case-section"><header class="sec-head"><div><span class="kind obs">Observed</span><h2>Market overview</h2><p class="muted">Data read ${esc(cov.updated)}. ${S.clubs.clubs.length} clubs in ${S.comps.length} competitions, season ${esc(CURRENT())}.</p></div></header>
    <div class="mk-grid" data-overview>${cov.competitions.map(c => { const t = tableOf(c.competition, CURRENT());
      return `<article class="mk-card" data-comp="${esc(c.competition)}"><h3>${esc(c.name)}</h3>${statusTag(c.current.status)}
        <div class="mk-kpis"><div><span>Clubs</span><b>${c.clubs}</b></div><div><span>${esc(c.current.season)} results</span><b>${c.current.matchesPlayed}<small class="muted">/${c.current.matchesExpected}</small></b></div>
          <div><span>Complete seasons</span><b>${c.completeSeasons}<small class="muted">/${c.seasons}</small></b></div><div><span>Financial figures</span><b data-fin-coverage>${c.financialCoverage.clubsWithReportedFigures}<small class="muted">/${c.financialCoverage.clubs}</small></b></div></div>
        ${t && t.rows.length ? `<p class="small muted">Leaders after results to ${esc(t.lastResult)} (computed):</p><ol class="small">${t.rows.slice(0, 3).map(r => `<li><a href="#club/${esc(r.club)}">${esc(r.name)}</a> — ${r.points} pts${r.sharedPositions ? ' (shared)' : ''}</li>`).join('')}</ol>` : `<p class="small na">No ${esc(CURRENT())} results from a rights-verified source.</p>`}
        ${c.identities ? `<p class="small" data-availability>Identities verified with Wikidata: ${c.identities.verified}/${c.clubs} · official names: ${c.officialNames}/${c.clubs} · points deductions verified: ${c.pointsAdjustments.seasonsVerified.length}/${c.seasons - c.unavailableSeasons.length} seasons · squads: not available</p>` : ''}
        <p class="small muted">${c.incompleteSeasons.length ? `Incomplete in the source: ${c.incompleteSeasons.map(esc).join(', ')}. ` : ''}${c.unavailableSeasons.length ? `Unavailable: ${c.unavailableSeasons.map(esc).join(', ')}.` : ''}</p></article>`; }).join('')}</div>
    <div class="mk-grid mk-gap">
      <article class="mk-card"><h3>Financial data</h3><p class="small">No club financial figure is published yet. Sources under rights review: ${S.registry.sources.filter(s => s.rights.status === 'pending-review').map(s => esc(s.name)).join('; ')}.</p></article>
      <article class="mk-card"><h3>Sources</h3><p class="small" data-source-status>${srcCount('verified')} verified · ${srcCount('pending-review')} pending review · ${srcCount('blocked')} blocked · ${srcCount('excluded')} excluded. <a href="#sources">Registry</a></p></article>
      <article class="mk-card"><h3>Economic feed</h3><p class="small">${esc(S.feed.status)} <a href="#feed">Structure</a></p></article></div></section>`;
}

function directory(q = '', comp = 'all') {
  const rows = S.clubs.clubs.filter(c => (comp === 'all' || c.competition === comp) && (!q || [c.name, c.officialName, ...c.aliases, c.wikidataQid].some(v => v && v.toLowerCase().includes(q.toLowerCase()))))
    .sort((a, b) => a.competition.localeCompare(b.competition) || (rowOf(a.id)?.position ?? 99) - (rowOf(b.id)?.position ?? 99) || a.name.localeCompare(b.name));
  return `<section class="case-section"><header class="sec-head"><div><h2>Club directory</h2><p class="muted">${S.clubs.clubs.length} clubs, ${esc(CURRENT())}. Position and points are computed from results available in rights-verified sources.</p></div></header>
    <form class="mk-filters" onsubmit="return false"><label>Search<input id="q" type="search" value="${esc(q)}" placeholder="Club name or Wikidata id" autocomplete="off"></label>
      <label>Competition<select id="comp"><option value="all">All competitions</option>${S.comps.map(c => `<option value="${c.id}" ${c.id === comp ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></form>
    <p class="small muted" data-count="${rows.length}">${rows.length} club(s)</p>
    <div class="table-wrap"><table class="mk-dir"><thead><tr><th>Club</th><th>Competition</th><th class="n">Pos.</th><th class="n">Pts</th><th class="n">Played</th><th>Revenue</th></tr></thead><tbody>
    ${rows.map(c => { const r = rowOf(c.id); return `<tr data-club="${esc(c.id)}"><td><a href="#club/${esc(c.id)}">${esc(c.name)}</a></td><td>${esc(compName(c.competition))}</td><td class="n">${r ? r.position : '<span class="na">—</span>'}</td><td class="n">${r ? r.points : '<span class="na">—</span>'}</td><td class="n">${r ? r.played : '<span class="na">—</span>'}</td><td class="na-cell"><span class="na">not available</span></td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">No club matches.</td></tr>'}</tbody></table></div></section>`;
}

function profile(id) {
  const c = club(id); if (!c) return `<p class="notice warn">Unknown club.</p>`;
  const ctx = clubContext(id, S), r = ctx.sporting.current, fin = ctx.financial;
  const factRow = (label, dp, unit = '') => `<tr><td>${esc(label)}</td><td>${dp?.value !== null && dp?.value !== undefined ? `${esc(typeof dp.value === 'number' ? dp.value.toLocaleString('en-GB') : dp.value)}${unit}` : '<span class="na">not available</span>'} ${dp ? tag(dp.nature) : ''}</td><td class="prov">${dp ? provLine(dp) : 'not in the source'}</td></tr>`;
  return `<section class="case-section" data-profile="${esc(id)}"><header class="sec-head"><div><span class="kind obs">Observed</span><h2>${esc(c.name)}</h2>
      <p class="muted">${esc(compName(c.competition))} · ${esc(c.country)} · Wikidata <a href="https://www.wikidata.org/wiki/${esc(c.wikidataQid)}" rel="noopener noreferrer" target="_blank">${esc(c.wikidataQid)}</a> · LANOVA id <span class="mono">${esc(c.id)}</span></p></div>
      <div class="btn-row"><a class="btn btn-ghost small" href="#compare/${esc(id)}">Compare</a><button class="btn btn-ghost small" type="button" data-export="${esc(id)}">Export club context (JSON)</button></div></header>
    <div class="tiles"><div><span>${esc(CURRENT())} position</span><b data-f="position">${r ? r.position : '—'}</b><em>${r ? `${r.played} played · ${r.points} pts · GD ${r.goalDifference}` : 'no results from a verified source'}</em></div>
      <div><span>Seasons in history</span><b>${ctx.sporting.history.length}</b><em>${ctx.sporting.history.filter(h => h.status === 'complete').length} complete</em></div>
      <div><span>Revenue</span><b class="na small-b" data-f="revenue">n/a</b><em>no rights-verified accounts imported</em></div>
      <div><span>Staff costs</span><b class="na small-b">n/a</b><em>no rights-verified accounts imported</em></div></div>
    <h3>League position by season</h3>${historyChart([id])}
    <details class="cov-table"><summary>History table (${ctx.sporting.history.length})</summary><div class="table-wrap"><table><thead><tr><th>Season</th><th>Competition</th><th class="n">Pos.</th><th class="n">Pld</th><th class="n">Pts</th><th class="n">GD</th><th>Status</th></tr></thead><tbody>
      ${ctx.sporting.history.map(h => `<tr><td>${esc(h.season)}</td><td>${esc(compName(h.competition))}</td><td class="n">${h.position}${h.sharedPositions ? '*' : ''}</td><td class="n">${h.played}</td><td class="n">${h.points}</td><td class="n">${h.goalDifference}</td><td>${statusTag(h.status)}${h.note ? `<br><span class="small muted">${esc(h.note)}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="small muted">${esc(S.standings.caveat)}</p></details>
    <h3>Financial profile</h3>
    <div class="table-wrap"><table class="mk-fin" data-financial><thead><tr><th>Metric</th><th>Value</th><th>Status and pending sources</th></tr></thead><tbody>
      ${Object.values(fin.metrics).map(m => `<tr data-metric="${esc(m.metric)}"><td>${esc(m.label)}${m.currency ? ` <span class="small muted">(${esc(m.currency)})</span>` : ''}</td><td>${m.value === null ? '<span class="na">not available</span>' : fmt(m.value)} ${tag(m.nature)}</td><td class="prov">${provLine(m)}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted">${esc(fin.status)} Reporting currency once imported: ${esc(fin.reportingCurrency)}; fiscal year and accounting standard will be stated per figure.</p>
    <h3>Identity and club facts</h3><div class="table-wrap"><table><tbody>
      ${factRow('Identity', c.identity)}${c.officialName ? `<tr><td>Official name</td><td>${esc(c.officialName)}</td><td class="prov">${esc(c.officialNameSource ?? '')}</td></tr>` : ''}${c.aliases?.length > 1 ? `<tr><td>Aliases</td><td class="small">${c.aliases.map(esc).join(' · ')}</td><td class="prov">release title and name; Wikidata labels and aliases where retrieved</td></tr>` : ''}${c.squad ? factRow('Squad', c.squad) : ''}${c.facts ? factRow('City', c.facts.city) + factRow('Stadium', c.facts.stadium) + factRow('Stadium capacity', c.facts.stadiumCapacity, ' seats') + factRow('Founded', c.facts.founded) : '<tr><td colspan="3" class="muted">No infobox facts in the source.</td></tr>'}</tbody></table></div></section>`;
}

function compare(ids) {
  ids = ids.filter(id => club(id)).slice(0, 4);
  const opts = sel => `<option value="">— add a club —</option>${S.clubs.clubs.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
  const ctx = ids.map(id => clubContext(id, S));
  const line = (label, f) => `<tr><td>${label}</td>${ctx.map(x => `<td class="n">${f(x)}</td>`).join('')}</tr>`;
  return `<section class="case-section"><header class="sec-head"><div><h2>Compare clubs</h2><p class="muted">Up to four clubs. Sporting figures are computed from results; financial figures are shown only when reported by a rights-verified source.</p></div></header>
    <div class="mk-compare-pick">${[0, 1, 2, 3].map(i => `<select data-slot="${i}" aria-label="Club ${i + 1}">${opts(ids[i])}</select>`).join('')}</div>
    ${ids.length < 2 ? '<p class="muted mk-gap">Choose at least two clubs.</p>' : `
    <div class="table-wrap mk-gap"><table data-compare><thead><tr><th>Measure</th>${ctx.map(x => `<th>${esc(x.club.name)}<br><span class="small muted">${esc(compName(x.club.competition))}</span></th>`).join('')}</tr></thead><tbody>
      ${line(`${esc(CURRENT())} position ${tag('DERIVED')}`, x => (x.sporting.current ? `${x.sporting.current.position}${x.sporting.current.sharedPositions ? '*' : ''}` : '<span class="na">—</span>'))}
      ${line('Points', x => x.sporting.current?.points ?? '<span class="na">—</span>')}${line('Played', x => x.sporting.current?.played ?? '<span class="na">—</span>')}${line('Goal difference', x => x.sporting.current?.goalDifference ?? '<span class="na">—</span>')}
      ${line('Seasons in top tier (in data)', x => x.sporting.history.filter(h => S.comps.find(c => c.id === h.competition).tier === 1).length)}
      ${line('Best top-tier position (complete seasons)', x => { const b = x.sporting.history.filter(h => h.status === 'complete' && S.comps.find(c => c.id === h.competition).tier === 1).map(h => h.position); return b.length ? Math.min(...b) : '<span class="na">—</span>'; })}
      ${['revenue', 'staffCosts', 'operatingResult', 'netDebt'].map(m => line(`${esc(ctx[0].financial.metrics[m].label)} ${tag('UNAVAILABLE')}`, x => fmt(x.financial.metrics[m].value))).join('')}
    </tbody></table></div><p class="small muted">Different competitions and seasons are not directly comparable; nothing here adjusts for league strength. ${esc(S.standings.caveat)}</p>
    <h3>League position by season</h3>${historyChart(ids)}`}</section>`;
}

function tables(comp = 'en-premier-league', season = CURRENT()) {
  const t = tableOf(comp, season), seasons = S.standings.tables.filter(x => x.competition === comp).map(x => x.season);
  return `<section class="case-section"><header class="sec-head"><div><span class="kind est">Derived</span><h2>League tables and history</h2><p class="muted">${esc(S.standings.caveat)}</p></div></header>
    <form class="mk-filters" onsubmit="return false"><label>Competition<select id="tcomp">${S.comps.map(c => `<option value="${c.id}" ${c.id === comp ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label>Season<select id="tseason">${seasons.map(s => `<option ${s === season ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label></form>
    ${!t || t.status === 'unavailable' ? `<p class="notice" data-table-status="unavailable">${esc(compName(comp))} ${esc(season)}: ${esc(t?.provenance?.reason ?? 'not available')}.</p>` : `
    <p data-table-status="${esc(t.status)}">${statusTag(t.status)} ${t.matchesPlayed}/${t.matchesExpected} results · last result ${esc(t.lastResult)} · licence ${esc(t.licence)}${t.note ? ` · ${esc(t.note)}` : ''}</p>
    <div class="table-wrap"><table data-table><thead><tr><th class="n">Pos.</th><th>Club</th><th class="n">Pld</th><th class="n">W</th><th class="n">D</th><th class="n">L</th><th class="n">GF</th><th class="n">GA</th><th class="n">GD</th><th class="n">Pts</th></tr></thead><tbody>
      ${t.rows.map(r => `<tr><td class="n">${r.position}${r.sharedPositions ? '*' : ''}</td><td>${r.club ? `<a href="#club/${esc(r.club)}">${esc(r.name)}</a>` : esc(r.name)}</td><td class="n">${r.played}</td><td class="n">${r.won}</td><td class="n">${r.drawn}</td><td class="n">${r.lost}</td><td class="n">${r.goalsFor}</td><td class="n">${r.goalsAgainst}</td><td class="n">${r.goalDifference}</td><td class="n">${r.points}${r.pointsAdjustment ? `<sup title="points adjustment">${r.pointsAdjustment > 0 ? '+' : ''}${r.pointsAdjustment}</sup>` : ''}</td></tr>`).join('')}</tbody></table></div>
    ${t.unresolved.length ? `<p class="small muted">* Shared positions: level on every criterion the source allows (${t.unresolved.map(u => `positions ${u.positions.join('–')}`).join('; ')}).</p>` : ''}
    ${t.crossCheck ? `<p class="small" data-crosscheck="${esc(t.crossCheck.status)}">External check against the published table: ${t.crossCheck.status === 'agrees' ? `agrees (${t.crossCheck.rowsAgree}/${t.crossCheck.rowsCompared} clubs: position, W/D/L, goals) — ${esc(t.crossCheck.document)}` : t.crossCheck.status === 'differences' ? `${t.crossCheck.mismatches.length} difference(s): ${t.crossCheck.mismatches.slice(0, 4).map(m => `${esc(m.club)} ${esc(m.field)} ${m.computed} vs ${m.published}`).join('; ')}` : esc(`${t.crossCheck.status} (${t.crossCheck.reason})`)}</p>` : ''}
    ${t.movements?.status === 'derived' ? `<p class="small" data-movements>Entered: ${t.movements.entered.map(m => `${esc(m.name)} (${esc(m.from)})`).join(', ') || 'none'}. Left: ${t.movements.left.map(m => `${esc(m.name)} (${esc(m.to)})`).join(', ') || 'none'}.</p>` : ''}
    <p class="small prov">${provLine(t.provenance)}</p>`}</section>`;
}

function feedView() {
  const f = S.feed;
  return `<section class="case-section"><header class="sec-head"><div><h2>Economic news and transactions</h2><p class="muted" data-feed-status>${esc(f.status)}</p></div></header>
    <p class="small">${f.items.length} item(s).</p><h3>Admission rules</h3><ul class="small">${f.admission.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
    <h3>Item structure</h3><div class="table-wrap"><table><tbody>${Object.entries(f.itemSchema).map(([k, v]) => `<tr><td class="mono">${esc(k)}</td><td class="small">${esc(Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : v)}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function sourcesView() {
  return `<section class="case-section" id="sources-reg"><header class="sec-head"><div><h2>Data-source registry</h2><p class="muted">Updated ${esc(S.registry.updated)}. ${esc(S.registry.note)}</p></div></header>
    <div class="table-wrap"><table data-registry><thead><tr><th>Source</th><th>Rights</th><th>Licence</th><th>Use in Markets</th></tr></thead><tbody>
    ${S.registry.sources.map(s => `<tr data-source="${esc(s.id)}"><td>${s.url && /^https?:/.test(s.url) ? `<a href="${esc(s.url)}" rel="noopener noreferrer" target="_blank">${esc(s.name)}</a>` : esc(s.name)}<br><span class="small muted">${esc(s.content)}</span></td>
      <td>${statusTag(s.rights.status === 'verified' ? 'complete' : s.rights.status === 'pending-review' ? 'in-progress' : 'unavailable').replace(/>[^<]*</, `>${esc(s.rights.status)}<`)}<br><span class="small muted">${esc(s.rights.conditions ?? '')}</span></td><td class="small">${esc(s.licence)}</td><td class="small">${esc(s.limits)}</td></tr>`).join('')}</tbody></table></div>
    <h3>Every published data point carries</h3><p class="small">source and exact reference · reporting period · date read · unit, currency and accounting basis for money · nature (reported, observed, derived, estimated, unavailable — simulated values are never published) · quality · publication rights.</p></section>`;
}

/* ------------------------------------------------------------------ routing */
function render() {
  const h = location.hash.slice(1) || 'overview', cut = h.indexOf('/'), view = cut < 0 ? h : h.slice(0, cut), arg = cut < 0 ? undefined : decodeURIComponent(h.slice(cut + 1));
  const tab = view === 'club' ? 'clubs' : view;
  document.querySelectorAll('[data-tab]').forEach(a => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  root.innerHTML = view === 'clubs' ? directory() : view === 'club' ? profile(arg) : view === 'compare' ? compare((arg ?? '').split(',').filter(Boolean)) : view === 'tables' ? tables(...(arg ?? '').split(',').filter(Boolean)) : view === 'feed' ? feedView() : view === 'sources' ? sourcesView() : overview();
  if (view !== 'overview') root.scrollIntoView({block: 'start'});
}
root.addEventListener('input', e => { if (e.target.id === 'q') { const c = document.getElementById('comp').value, pos = e.target.selectionStart; root.innerHTML = directory(e.target.value, c); const q = document.getElementById('q'); q.focus(); q.setSelectionRange(pos, pos); } });
root.addEventListener('change', e => {
  if (e.target.id === 'comp') root.innerHTML = directory(document.getElementById('q').value, e.target.value);
  if (e.target.matches('[data-slot]')) location.hash = `compare/${[...root.querySelectorAll('[data-slot]')].map(s => s.value).filter(Boolean).join(',')}`;
  if (e.target.id === 'tcomp') location.hash = `tables/${e.target.value}`;
  if (e.target.id === 'tseason') location.hash = `tables/${document.getElementById('tcomp').value},${e.target.value}`;
});
root.addEventListener('click', e => {
  const b = e.target.closest('[data-export]'); if (!b) return;
  const ctx = clubContext(b.dataset.export, S), errors = validateContext(ctx, S.sources);
  if (errors.length) { alert(`Export refused: ${errors.join('; ')}`); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(ctx, null, 1)], {type: 'application/json'})); a.download = `lanova-market-${b.dataset.export}.json`; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
});
addEventListener('hashchange', render);

// Every data file must have the exact SHA-256 pinned by the reviewed publication policy; otherwise nothing is shown
// (fail closed). This protects the page against a data file changed without the policy, not against a changed policy.
const hex = buf => [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
const getBytes = f => fetch(f, {cache: 'no-cache'}).then(r => { if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r.arrayBuffer(); });
const FILES = ['clubs.cc-by-sa.json', 'standings.cc-by-sa.json', 'financials.json', 'feed.json', 'coverage.json', 'source-registry.json', 'competitions.json'];
getBytes('publication-policy.json').then(b => JSON.parse(new TextDecoder().decode(b))).then(policy => {
  if (policy.defaultDecision !== 'DENY' || !policy.artifacts) throw new Error('publication policy invalid');
  if (!globalThis.crypto?.subtle) throw new Error('integrity cannot be verified in this browser (no Web Crypto)');
  return Promise.all(FILES.map(f => getBytes(`data/${f}`).then(async b => {
    const want = policy.artifacts[`lanova/markets/data/${f}`];
    if (!want || hex(await crypto.subtle.digest('SHA-256', b)) !== want) throw new Error(`${f}: not the approved version`);
    return JSON.parse(new TextDecoder().decode(b));
  })));
})
  .then(([clubs, standings, financials, feed, coverage, registry, comps]) => {
    Object.assign(S, {clubs, standings, financials, feed, coverage, registry, comps: comps.competitions, sources: checkRegistry(registry)}); render();
  }).catch(e => { root.innerHTML = `<p class="notice warn" role="alert">Markets data could not be loaded (${esc(e.message)}).</p>`; });
