"""
Restores and verifies the provenance of every result the OpenFootballBase release took from a Wikipedia results matrix
(resultOrigin "wikipedia" in lanova/markets/data/inputs/ofb-results-2012-2027.cc-by-sa.json).

For each season page it records the exact revision that was current when the release was generated
(2026-11-23T13:49:13Z): page, language, revision id, timestamp, MediaWiki SHA-1 and the SHA-256 of the revision's
wikitext. It then reads the results matrix of that revision ({{#invoke:Sports results}}: |name_XXX= and
|match_XXX_YYY= parameters) and checks every such result cell by cell. Output (committed):
  lanova/markets/data/inputs/wikipedia-results-evidence.json
The fetched revisions are NOT committed (anyone can re-read them by revision id); only facts and hashes are stored.

Fetch the two revisions first (MediaWiki API, revision current at the release time; see the README). Then:
  python3 scripts/markets/verify_wikipedia_results.py [--revisions DIR] [--check]   (default: the committed revisions)
where DIR holds either <key>.text.json (action=query&revids=...&prop=revisions&rvprop=ids|timestamp|sha1|content&rvslots=main)
or <key>.rev.json (revision metadata, incl. SHA-1) and <key>.raw.txt (index.php?oldid=<revid>&action=raw). In both cases the
SHA-1 of the text must equal the SHA-1 MediaWiki publishes for the revision, or the page's results stay unconfirmed.
"""
import argparse, hashlib, json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
IN = os.path.join(ROOT, 'lanova/markets/data/inputs/ofb-results-2012-2027.cc-by-sa.json')
OUT = os.path.join(ROOT, 'lanova/markets/data/inputs/wikipedia-results-evidence.json')
LOG = os.path.join(ROOT, 'lanova/markets/data/sources/wikipedia/retrievals.json')
ES = os.path.join(ROOT, 'lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json')
WD = os.path.join(ROOT, 'lanova/markets/data/inputs/wikidata-clubs.cc0.json')   # verified identities and aliases (Wikidata QID)
PAGES = {('en-premier-league', '2026/27'): ('en', '2026–27 Premier League', 'epl2627'), ('es-laliga', '2024/25'): ('en', '2024–25 La Liga', 'll2425')}
MATCH = re.compile(r'\|\s*match_[A-Z0-9]{2,4}_[A-Z0-9]{2,4}\s*=')
NORM = lambda s: ''.join(c for c in unicodedata.normalize('NFKD', s).lower() if c.isalnum())
DASH = re.compile(r'^\s*(\d+)\s*[–-]\s*(\d+)\s*$')


def matrix(text):
    names = {}
    for ab, target in re.findall(r'\|\s*name_([A-Z0-9]{2,4})\s*=\s*(?:\{\{[^}|]*\}\}\s*|\{\{\w+\|)?\[\[([^\]|]+)', text): names[ab] = target.strip().replace('_', ' ')
    cells = {}
    for h, a, raw in re.findall(r'\|\s*match_([A-Z0-9]{2,4})_([A-Z0-9]{2,4})\s*=([^\n]*)', text):
        v = re.sub(r'<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->', '', raw).strip()
        link = re.match(r'^\[\[[^|\]]*\|([^\]]*)\]\]', v); v = link.group(1) if link else v
        m = DASH.match(v); cells[(h, a)] = (int(m.group(1)), int(m.group(2))) if m else None
    return names, cells


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--revisions', help='directory of fetched revisions; default: the committed revisions (lanova/markets/data/sources/wikipedia)'); ap.add_argument('--check', action='store_true'); a = ap.parse_args()
    data = json.load(open(IN)); cols = data['columns']; ix = {c: i for i, c in enumerate(cols)}
    docs, rows, problems = [], [], []
    es_alias = {c['wikidataQid']: set([c['name'], *c.get('aliases', [])]) for c in json.load(open(ES, encoding='utf-8'))['clubs']}
    wd = json.load(open(WD, encoding='utf-8'))['entities'] if os.path.exists(WD) else {}
    logs = json.load(open(LOG, encoding='utf-8'))['revisions'] if os.path.exists(LOG) else []
    pages = dict(PAGES)   # every competition/season with Wikipedia-sourced results; its revision from the log (or none → unconfirmed)
    for m in data['matches']:
        cs = (m[ix['competition']], m[ix['season']])
        if m[ix['resultOrigin']] == 'wikipedia' and cs not in pages:
            cand = [r for r in logs if r.get('competition') == cs[0] and r.get('season') == cs[1]]   # the season page, or its transcluded table template
            e = next((r for r in cand if MATCH.search(open(os.path.join(ROOT, r['file']), encoding='utf-8').read())), cand[0] if cand else None)
            pages[cs] = ('en', e['page'], e['key']) if e else ('en', f'{cs[0]} {cs[1]}', None)
    for (comp, season), (lang, page, key) in sorted(pages.items()):
        got = None
        if not a.revisions:   # committed bytes + retrieval log (as reviewed)
            log = {r['key']: r for r in logs}.get(key)
            if log:
                r = {k: log[k] for k in ('revid', 'timestamp')}; r['sha1'] = log['mediawikiSha1']
                got = (log['page'], r, open(os.path.join(ROOT, log['file']), encoding='utf-8', newline='').read())
        path = os.path.join(a.revisions or '', f'{key}.text.json'); raw = os.path.join(a.revisions or '', f'{key}.raw.txt')
        if not key: path = raw = '/nonexistent'
        try: json.load(open(path))
        except (OSError, ValueError): path = path + '.unreadable'   # missing or not JSON (e.g. an HTTP error page)
        if got: pass
        elif a.revisions and os.path.exists(path):
            rev = json.load(open(path))['query']['pages'][0]; r = rev['revisions'][0]; got = (rev['title'], r, r['slots']['main']['content'])
        elif a.revisions and os.path.exists(raw):   # metadata from the API (<key>.rev.json), text from index.php?oldid=<revid>&action=raw
            rev = json.load(open(os.path.join(a.revisions, f'{key}.rev.json')))['query']['pages'][0]; r = rev['revisions'][0]
            got = (rev['title'], r, open(raw, encoding='utf-8', newline='').read())
        if got and hashlib.sha1(got[2].encode('utf-8')).hexdigest() != got[1]['sha1']:
            problems.append(f'{comp} {season}: text of revision {got[1]["revid"]} does not have the SHA-1 published by MediaWiki'); got = None
        if not got:   # revision not obtained or not authentic: every result of the page stays unconfirmed (fail closed)
            for m in data['matches']:
                if m[ix['competition']] == comp and m[ix['season']] == season and m[ix['resultOrigin']] == 'wikipedia':
                    rows.append({'matchId': m[ix['matchId']], 'document': None, 'locator': None, 'scoreInRevision': None, 'scoreInRecord': [m[ix['homeGoals']], m[ix['awayGoals']]], 'agrees': False})
            problems.append(f'{comp} {season}: revision of "{page}" not obtained — its results are not confirmed and are excluded'); continue
        title, r, text = got
        doc_id = f'wikipedia:{lang}:{page}@{r["revid"]}'
        docs.append({'id': doc_id, 'lang': lang, 'page': title, 'revid': r['revid'], 'timestamp': r['timestamp'], 'mediawikiSha1': r['sha1'],
            'wikitextSha256': hashlib.sha256(text.encode('utf-8')).hexdigest(), 'url': f'https://{lang}.wikipedia.org/w/index.php?oldid={r["revid"]}',
            'licence': 'CC BY-SA 4.0', 'attribution': f'Wikipedia contributors, "{title}", revision {r["revid"]} ({r["timestamp"]})', 'textCheck': 'SHA-1 of the wikitext equals the SHA-1 published by MediaWiki for this revision',
            'selection': 'revision current at 2026-11-23T13:49:13Z (OpenFootballBase data-1.24.6 generated)'})
        names, cells = matrix(text); by_title = {t: ab for ab, t in names.items()}
        # A club is matched by its Wikipedia title; otherwise only through an alias that the verified LANOVA Spain registry
        # gives for the SAME Wikidata QID as the release's club record (recorded in the row).
        def abbr(title, via):
            if title in by_title: return by_title[title]
            q = data['clubs'].get(title, {}).get('wikidataQid')
            for ab, t in names.items():
                if q and t in es_alias.get(q, ()): via.append(f'"{t}" = "{title}" ({q}, alias in lanova/cases/spain-data/clubs-2026-27.cc-by-sa.json)'); return ab
            for ab, t in names.items():
                if q and wd.get(q, {}).get('enwiki') == t: via.append(f'"{t}" = "{title}" ({q}, Wikidata enwiki sitelink, inputs/wikidata-clubs.cc0.json)'); return ab
            hits = [ab for ab, t in names.items() if NORM(t) == NORM(title)]
            if len(hits) == 1 and sum(NORM(x) == NORM(title) for x in season_titles) == 1: via.append(f'"{names[hits[0]]}" = "{title}" (same title up to punctuation, unique in the season)'); return hits[0]
            return None
        season_titles = {x for mm in data['matches'] if mm[ix['competition']] == comp and mm[ix['season']] == season for x in (mm[ix['home']], mm[ix['away']])}
        for m in data['matches']:
            if m[ix['competition']] != comp or m[ix['season']] != season or m[ix['resultOrigin']] != 'wikipedia': continue
            via = []; h, aw = abbr(m[ix['home']], via), abbr(m[ix['away']], via)
            cell = f'match_{h}_{aw}' if h and aw else None
            found = cells.get((h, aw)) if cell else None
            rec = [m[ix['homeGoals']], m[ix['awayGoals']]]
            agrees = found is not None and list(found) == rec
            if not agrees: problems.append(f'{comp} {season} match {m[ix["matchId"]]}: {m[ix["home"]]} v {m[ix["away"]]} {rec} — revision cell {cell}: {found}')
            rows.append({'matchId': m[ix['matchId']], 'document': doc_id, 'locator': cell, 'scoreInRevision': list(found) if found else None, 'scoreInRecord': rec, 'agrees': agrees, **({'nameMatch': via} if via else {})})
    out = {'schema': 'lanova-market-wikipedia-evidence-v1', 'purpose': 'record-level provenance of results taken from Wikipedia results matrices by the OpenFootballBase release',
        'licence': 'facts and hashes only; the documents are CC BY-SA 4.0 (attribution below)', 'documents': docs, 'rows': sorted(rows, key=lambda x: x['matchId']),
        'summary': {'rows': len(rows), 'agree': sum(r['agrees'] for r in rows), 'problems': problems}}
    text = json.dumps(out, ensure_ascii=False, indent=1) + '\n'
    if a.check:
        same = os.path.exists(OUT) and open(OUT, encoding='utf-8').read() == text; print('reproduced exactly' if same else 'differs'); sys.exit(0 if same else 1)
    open(OUT, 'w', encoding='utf-8').write(text)
    print(f'{len(rows)} Wikipedia-sourced results checked: {out["summary"]["agree"]} agree with the revision; problems: {problems or "none"}')


if __name__ == '__main__':
    main()
