"""
Imports fetched Wikipedia season revisions into the repository as evidence (CC BY-SA 4.0, attributed), byte for byte:
  lanova/markets/data/sources/wikipedia/<key>-<revid>.wikitext  and their entries in retrievals.json.
Input: a fetch directory with log.json (first retrieval: selection query + raw text) and, optionally, log2.json
(second, independent retrieval of the same revision). A revision is imported only if the SHA-1 of the bytes equals the
SHA-1 MediaWiki published for it; retrievals are recorded as observed (time, URL, status, Last-Modified, hashes).
Idempotent. Usage: python3 scripts/markets/import_wikipedia_revisions.py --dir DIR [--require-two]
"""
import argparse, hashlib, json, os, shutil, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
W = 'lanova/markets/data/sources/wikipedia'; LOG = os.path.join(ROOT, W, 'retrievals.json')
COMP = {'ita-sa': 'it-serie-a', 'eng-ch': 'en-championship', 'deu-bl': 'de-bundesliga'}
API = 'https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvlimit=1&rvstart=2026-11-23T13:49:13Z&rvdir=older&rvprop=ids%7Ctimestamp%7Csha1%7Csize&format=json&formatversion=2&titles='


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dir', required=True); ap.add_argument('--require-two', action='store_true', help='import only revisions retrieved twice with identical bytes'); a = ap.parse_args()
    log = json.load(open(LOG, encoding='utf-8')); fetched = json.load(open(os.path.join(a.dir, 'log.json')))
    if os.path.exists(os.path.join(a.dir, 'log_tpl.json')): fetched.update(json.load(open(os.path.join(a.dir, 'log_tpl.json'))))   # transcluded table templates
    second = json.load(open(os.path.join(a.dir, 'log2.json'))) if os.path.exists(os.path.join(a.dir, 'log2.json')) else {}
    for r in log['revisions']:   # existing entries gain their competition and season
        r.setdefault('competition', {'epl2627': 'en-premier-league', 'll2425': 'es-laliga'}.get(r['key'])); r.setdefault('season', {'epl2627': '2026/27', 'll2425': '2024/25'}.get(r['key']))
    by = {r['key']: r for r in log['revisions']}; added = 0
    for key, m in sorted(fetched.items()):
        src = os.path.join(a.dir, f'{key}.wikitext')
        if not m.get('sha256') or not os.path.exists(src): continue
        b = open(src, 'rb').read()
        if hashlib.sha1(b).hexdigest() != m['sha1']: print('REFUSED (SHA-1 differs from MediaWiki):', key); continue
        base = key[:-4] if key.endswith('-tpl') else key; y = int(base[-4:]); season = f'{y}/{str(y + 1)[2:]}'; rel = f'{W}/{key}-{m["revid"]}.wikitext'
        ret = [{'route': 'index.php raw (action=raw&oldid)', 'url': f'https://en.wikipedia.org/w/index.php?oldid={m["revid"]}&action=raw', 'retrievedAt': m['rawAt'], 'httpStatus': 200,
                **({'lastModified': m['lastModified']} if m.get('lastModified') else {}), 'sha1': hashlib.sha1(b).hexdigest(), 'sha256': hashlib.sha256(b).hexdigest(), 'bytes': len(b)}]
        s2 = second.get(key)
        if a.require_two and not (s2 and s2.get('revid') == m['revid'] and s2.get('sha256') == hashlib.sha256(b).hexdigest()): continue
        shutil.copyfile(src, os.path.join(ROOT, rel))
        if s2 and s2.get('revid') == m['revid']:
            ret.append({'route': s2['route'], 'url': s2['url'], 'retrievedAt': s2['at'], 'httpStatus': s2['status'], **({'lastModified': s2['lastModified']} if s2.get('lastModified') else {}),
                        'sha1': s2['sha1'], 'sha256': s2['sha256'], 'bytes': s2['bytes']})
        entry = {'key': key, 'lang': 'en', 'page': m['title'], 'pageid': m['pageid'], 'revid': m['revid'], 'timestamp': m['timestamp'], 'size': m['size'], 'mediawikiSha1': m['sha1'], 'file': rel,
                 'selection': {'rule': 'latest revision at or before 2026-11-23T13:49:13Z (generation time of OpenFootballBase data-1.24.6)', 'query': API + urllib.parse.quote(m['title']), 'answeredAt': m['metaAt'],
                               'answer': {'revid': m['revid'], 'sha1': m['sha1'], 'size': m['size']}},
                 'retrievals': ret, 'competition': COMP[key[:6]], 'season': season, 'role': f'table template transcluded by {m["transcludedBy"]}' if m.get('transcludedBy') else 'season page', 'licence': 'CC BY-SA 4.0',
                 'attribution': f'Wikipedia contributors, "{m["title"]}", revision {m["revid"]} ({m["timestamp"]}), https://en.wikipedia.org/w/index.php?oldid={m["revid"]} — CC BY-SA 4.0'}
        if key not in by: log['revisions'].append(entry); added += 1
        else: by[key].update(entry)
        by[key] = entry
    log['revisions'].sort(key=lambda r: (r['key'] not in ('epl2627', 'll2425'), r.get('competition') or '', r.get('season') or ''))
    open(LOG, 'w', encoding='utf-8').write(json.dumps(log, ensure_ascii=False, indent=1) + '\n')
    print(f'{added} revisions added; {len(log["revisions"])} in the log; with two retrievals: {sum(1 for r in log["revisions"] if len(r["retrievals"]) >= 2)}')


if __name__ == '__main__':
    main()
