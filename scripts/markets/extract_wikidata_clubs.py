"""
Club identities from Wikidata (CC0) for the clubs of Serie A, the Championship, the Bundesliga and the Premier League
(2012/13–2026/27) in the Markets input, used to verify identities independently of the
OpenFootballBase release and to give official names and aliases.

Input: the raw wbgetentities responses (props labels|aliases|claims|sitelinks, languages en|it|de, sitefilter enwiki),
retrieved once (not committed; its SHA-256 is recorded). Output (committed, CC0):
  lanova/markets/data/inputs/wikidata-clubs.cc0.json
Per entity: English Wikipedia sitelink title, labels and aliases (en/it/de), official names (P1448) with language,
instance-of (P31), country (P17), home venue ids (P115), inception (P571). Nothing else.

A second raw file (--extra, same props) may add clubs the release does not list but a committed Wikipedia results
matrix links (e.g. a season absent from the release); its entities are added as retrieved and its SHA-256 recorded.

Usage: python3 scripts/markets/extract_wikidata_clubs.py --raw FILE [--extra FILE] [--check]
"""
import argparse, hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'lanova/markets/data/inputs/wikidata-clubs.cc0.json')
IN = os.path.join(ROOT, 'lanova/markets/data/inputs/ofb-results-2012-2027.cc-by-sa.json')
COMPS = ('it-serie-a', 'en-championship', 'de-bundesliga', 'en-premier-league')   # English clubs move between the two English divisions


def ids(e, p): return sorted({c['mainsnak']['datavalue']['value']['id'] for c in e.get('claims', {}).get(p, []) if c['mainsnak'].get('datavalue')})


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--raw', required=True); ap.add_argument('--extra'); ap.add_argument('--check', action='store_true'); a = ap.parse_args()
    rawb = open(a.raw, 'rb').read(); raw = json.loads(rawb)
    data = json.load(open(IN, encoding='utf-8'))
    ix = {c: i for i, c in enumerate(data['columns'])}
    titles = {t for m in data['matches'] if m[ix['competition']] in COMPS for t in (m[ix['home']], m[ix['away']])}
    wanted = sorted({data['clubs'][t]['wikidataQid'] for t in titles if data['clubs'][t].get('wikidataQid')})
    extrab = open(a.extra, 'rb').read() if a.extra else None
    if extrab: extra = json.loads(extrab)['entities']; wanted = sorted(set(wanted) | {q for q, e in extra.items() if 'missing' not in e}); raw['entities'] = {**extra, **raw['entities']}
    ents, missing = {}, []
    for q in wanted:
        e = raw['entities'].get(q)
        if not e or 'missing' in e: missing.append(q); continue
        ents[q] = {'enwiki': e.get('sitelinks', {}).get('enwiki', {}).get('title'),
            'labels': {l: v['value'] for l, v in sorted(e.get('labels', {}).items())},
            'aliases': {l: sorted({x['value'] for x in v}) for l, v in sorted(e.get('aliases', {}).items())},
            'officialNames': sorted({(c['mainsnak']['datavalue']['value']['text'], c['mainsnak']['datavalue']['value']['language']) for c in e.get('claims', {}).get('P1448', []) if c['mainsnak'].get('datavalue') and c.get('rank') != 'deprecated'}),
            'instanceOf': ids(e, 'P31'), 'country': ids(e, 'P17'), 'homeVenue': ids(e, 'P115'),
            'inception': sorted({c['mainsnak']['datavalue']['value']['time'] for c in e.get('claims', {}).get('P571', []) if c['mainsnak'].get('datavalue')})}
        ents[q]['officialNames'] = [{'text': t, 'lang': l} for t, l in ents[q]['officialNames']]
    out = {'schema': 'lanova-market-wikidata-clubs-v1', 'licence': 'CC0 1.0 (Wikidata)', 'source': {'api': 'https://www.wikidata.org/w/api.php?action=wbgetentities (props labels|aliases|claims|sitelinks; languages en|it|de; sitefilter enwiki)',
        'retrievedAt': raw.get('retrievedAt'), 'rawSha256': hashlib.sha256(rawb).hexdigest(),
        **({'extraRetrievedAt': json.loads(extrab).get('retrievedAt'), 'extraSha256': hashlib.sha256(extrab).hexdigest(), 'extraNote': 'clubs linked by a committed Wikipedia results matrix that the release does not list'} if extrab else {})}, 'entities': ents, 'missing': missing}
    text = json.dumps(out, ensure_ascii=False, indent=1, sort_keys=False) + '\n'
    if a.check:
        same = os.path.exists(OUT) and open(OUT, encoding='utf-8').read() == text; print('reproduced exactly' if same else 'differs'); sys.exit(0 if same else 1)
    open(OUT, 'w', encoding='utf-8').write(text); print(f'{len(ents)} entities, {len(missing)} missing')


if __name__ == '__main__':
    main()
