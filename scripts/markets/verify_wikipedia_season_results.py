"""
Independent re-verification (Python, no shared code with the JS extractor) of
lanova/markets/data/inputs/wikipedia-season-results.json: the results LANOVA reads from a Wikipedia results matrix for a
season absent from the OpenFootballBase release.

For every usable page: the committed revision file must have the SHA-256 recorded and the SHA-1 MediaWiki published
(retrieval log); every club code must link the recorded page; every result must equal its |match_H_A= cell; the page
must hold exactly n*(n-1) results for its n clubs; the season must be absent from the release; a club the release does
not list must be identified through the pinned Wikidata extract (enwiki sitelink).
Usage (repo root): python3 scripts/markets/verify_wikipedia_season_results.py   (exit 1 on any problem)
"""
import hashlib, json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
D = os.path.join(ROOT, 'lanova/markets/data')
NORM = lambda s: ''.join(c for c in unicodedata.normalize('NFKD', s).lower() if c.isalnum())


def cells_of(text):
    i = text.lower().find('{{#invoke:sports results')
    if i < 0: return {}, {}
    body = re.sub(r'<!--.*?-->|<ref[^>]*/>|<ref.*?</ref>', '', text[i:], flags=re.S)
    names = {k: v.strip().replace('_', ' ') for k, v in re.findall(r'^\s*\|\s*name_([^\s_=|]+)\s*=\s*\[\[([^\]|]+)', body, flags=re.M)}
    cells = {}
    for key, val in re.findall(r'^\s*\|\s*match_([^\s=|]+)\s*=([^\n]*)', body, flags=re.M):
        parts = [(key[:j], key[j + 1:]) for j, ch in enumerate(key) if ch == '_' and key[:j] in names and key[j + 1:] in names]
        if len(parts) != 1: continue
        v = val.strip(); m = re.match(r'^\[\[[^|\]]*\|([^\]]*)\]\]', v); v = m.group(1) if m else v
        s = re.match(r'^\s*(\d+)\s*[–-]\s*(\d+)\s*$', v); cells[parts[0]] = (int(s.group(1)), int(s.group(2))) if s else None
    return names, cells


def main():
    sr = json.load(open(os.path.join(D, 'inputs/wikipedia-season-results.json'), encoding='utf-8'))
    log = {r['file']: r for r in json.load(open(os.path.join(D, 'sources/wikipedia/retrievals.json'), encoding='utf-8'))['revisions']}
    rel = json.load(open(os.path.join(D, 'inputs/ofb-results-2012-2027.cc-by-sa.json'), encoding='utf-8'))
    wd = json.load(open(os.path.join(D, 'inputs/wikidata-clubs.cc0.json'), encoding='utf-8'))['entities']
    comps = {c['id']: c for c in json.load(open(os.path.join(D, 'competitions.json'), encoding='utf-8'))['competitions']}
    ix = {c: i for i, c in enumerate(rel['columns'])}
    in_rel = {(m[ix['competition']], m[ix['season']]) for m in rel['matches']}
    problems, n = [], 0
    for p in sr['pages']:
        if not p['usable']: continue
        w = f"{p['competition']} {p['season']}"
        b = open(os.path.join(ROOT, p['file']), 'rb').read(); lg = log.get(p['file'])
        if hashlib.sha256(b).hexdigest() != p['sha256']: problems.append(f'{w}: file SHA-256 differs')
        if not lg or hashlib.sha1(b).hexdigest() != lg['mediawikiSha1'] or lg['revid'] != p['revid']: problems.append(f'{w}: revision not the logged MediaWiki revision')
        if (p['competition'], p['season']) in in_rel: problems.append(f'{w}: season is in the release')
        names, cells = cells_of(b.decode('utf-8'))
        codes = {c['code']: c for c in p['clubs']}
        if set(codes) != set(names) or len(codes) != comps[p['competition']]['clubs']: problems.append(f'{w}: clubs differ from the matrix or the competition size')
        for c in p['clubs']:
            if names.get(c['code']) != c['link']: problems.append(f"{w}: code {c['code']} links {names.get(c['code'])}, recorded {c['link']}")
            if c['club'] in rel['clubs']:
                enwiki = wd.get(rel['clubs'][c['club']].get('wikidataQid'), {}).get('enwiki') or ''
                if NORM(c['club']) != NORM(c['link']) and NORM(enwiki) != NORM(c['link']): problems.append(f"{w}: {c['link']} -> {c['club']} not justified")
            elif not (c['wikidataQid'] in wd and NORM(wd[c['wikidataQid']].get('enwiki') or '') == NORM(c['link'])): problems.append(f"{w}: {c['link']} not identified by the Wikidata extract")
        by = {(c['club']): c['code'] for c in p['clubs']}
        if len(p['matches']) != len(codes) * (len(codes) - 1): problems.append(f"{w}: {len(p['matches'])} results, expected {len(codes) * (len(codes) - 1)}")
        for m in p['matches']:
            n += 1; h, a = by.get(m['home']), by.get(m['away'])
            if m['locator'] != f'match_{h}_{a}' or cells.get((h, a)) != (m['homeGoals'], m['awayGoals']): problems.append(f"{w}: {m['matchId']} differs from cell match_{h}_{a} ({cells.get((h, a))})")
    print(f"{n} results of seasons absent from the release re-verified against the committed revisions; problems: {problems or 'none'}")
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
