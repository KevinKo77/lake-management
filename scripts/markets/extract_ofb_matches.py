"""
Market Intelligence V1 — extracts league results and club identities from the pinned OpenFootballBase-Data release
(data-1.24.6, verified by scripts/spain/verify_ofb_archive.py) into one compact, committed input file:
  lanova/markets/data/inputs/ofb-results-2012-2027.cc-by-sa.json

Scope: Premier League (ENG-PL), LaLiga (ESP-LL), LaLiga 2 (ESP-SD), Serie A (ITA-SA), EFL Championship (ENG-CH) and
Bundesliga (DEU-BL), seasons 2012/13 to 2026/27, league (regular-season) matches only: a second meeting of the same home/away pair in a season (play-off) is excluded.
Each result keeps its origin: "openfootball" (CC0) or "wikipedia" (CC BY-SA 4.0, results matrix of the season page).
Club identities: Wikipedia page title (the join key of the release) and Wikidata QID (CC0); also the club facts the
release reads from the Wikipedia infobox (city, stadium, founded) — CC BY-SA 4.0, published as reported, unverified.
No line-ups, no player data, no "full" files. Deterministic: sorted output, no clock.

Usage: python3 scripts/markets/extract_ofb_matches.py --ofb DIR [--check]
"""
import argparse, json, os, sys
import duckdb

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'lanova/markets/data/inputs/ofb-results-2012-2027.cc-by-sa.json')
COMPS = {'ENG-PL': 'en-premier-league', 'ESP-LL': 'es-laliga', 'ESP-SD': 'es-laliga-2', 'ITA-SA': 'it-serie-a', 'ENG-CH': 'en-championship', 'DEU-BL': 'de-bundesliga'}
SEASONS = [f'{y}/{str(y + 1)[2:]}' for y in range(2012, 2027)]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--ofb', required=True); ap.add_argument('--check', action='store_true'); a = ap.parse_args()
    man = json.load(open(os.path.join(a.ofb, 'manifest.json'))); con = duckdb.connect()
    rel = json.load(open(os.path.join(ROOT, 'lanova/cases/spain-data/evidence/openfootballbase-release.json')))
    mt = os.path.join(a.ofb, man['tables']['match']['path']); cl = os.path.join(a.ofb, man['tables']['club']['path'])
    # LaLiga 2026/27 is NOT extracted: Markets uses the approved LANOVA Spain dataset for it (official corrections).
    rows = con.execute(f"""SELECT match_id, competition, season, match_date::VARCHAR, round, home_club, away_club, ft_home, ft_away, coalesce(result_source, ''), source_ref
        FROM read_parquet('{mt}') WHERE competition IN ({','.join(repr(c) for c in COMPS)}) AND season IN ({','.join(repr(s) for s in SEASONS)})
          AND NOT (competition = 'ESP-LL' AND season = '2026/27')
        ORDER BY competition, season, match_date, home_club, away_club, match_id""").fetchall()
    matches, problems, titles, seen = [], [], set(), set()
    for mid, comp, season, date, rnd, h, aw, fh, fa, src, ref in rows:
        # In a double round-robin each ordered (home, away) pair meets once: a later meeting of the same pair in the
        # season is a play-off (semi-final, final, Serie A tie-break match) and is excluded from the league table.
        if comp in ('ITA-SA', 'ENG-CH', 'DEU-BL'):
            if (comp, season, h, aw) in seen: problems.append(f'{comp} {season} {date}: {h} v {aw} already met in this season (round "{rnd}") — play-off match {mid} excluded from the league table'); continue
            seen.add((comp, season, h, aw))
        if not h or not aw: problems.append(f'{comp} {season} {date}: club not identified in the release ({h or "?"} v {aw or "?"}) — match {mid} excluded'); continue
        titles.update([h, aw]); played = fh is not None
        matches.append([mid, COMPS[comp], season, date, rnd, h, aw, fh if played else None, fa if played else None, ('wikipedia' if src == 'wikipedia' else 'openfootball') if played else None, ref])
    clubs = {}
    for qid, title, name, city, stadium, cap, founded, cc in con.execute(f"SELECT wikidata_qid, wikipedia_title, name_en, city, stadium, stadium_capacity, founded, country_iso FROM read_parquet('{cl}')").fetchall():
        if title in titles: clubs[title] = {'wikipediaTitle': title, 'wikidataQid': qid or None, 'name': name or title, 'country': cc or None, 'city': city or None, 'stadium': stadium or None,
            'stadiumCapacity': int(cap) if cap else None, 'founded': str(founded) if founded else None}
    for t in sorted(titles - set(clubs)): problems.append(f'club {t} not found in the club table'); clubs[t] = {'wikipediaTitle': t, 'wikidataQid': None, 'name': t}
    out = {'schema': 'lanova-market-input-results-v1', 'licence': 'CC BY-SA 4.0 (results from Wikipedia) and CC0 1.0 (results from openfootball), per row',
        'attribution': ['OpenFootballBase-Data release data-1.24.6 (github.com/florentfougeres/OpenFootballBase-Data): results from openfootball (CC0) and from Wikipedia season pages (CC BY-SA 4.0); club facts from Wikipedia infoboxes (CC BY-SA 4.0); identifiers from Wikidata (CC0).'],
        'source': {'release': rel['release'], 'releaseCommit': rel['releaseCommit'], 'archive': rel['archive'], 'archiveSha256': rel['archiveSha256'], 'manifestGeneratedAt': rel['manifestGeneratedAt'],
            'files': {k: {'path': man['tables'][k]['path'], 'sha256': man['tables'][k]['sha256']} for k in ('match', 'club')}},
        'columns': ['matchId', 'competition', 'season', 'date', 'round', 'home', 'away', 'homeGoals', 'awayGoals', 'resultOrigin', 'sourceRef'],
        'notes': ['matchId is match_id in the release match table (record-level locator).', 'resultOrigin "wikipedia": the release took the score from the results matrix of the season page on Wikipedia (sourceRef names only the openfootball fixture file); the exact revision and cell of each such score are in inputs/wikipedia-results-evidence.json.', 'LaLiga 2026/27 is not extracted: the approved LANOVA Spain dataset is used instead.'],
        'clubs': dict(sorted(clubs.items())), 'matches': matches, 'problems': problems}
    text = json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n'
    if a.check:
        same = os.path.exists(OUT) and open(OUT, encoding='utf-8').read() == text
        print('reproduced exactly' if same else 'differs'); sys.exit(0 if same else 1)
    os.makedirs(os.path.dirname(OUT), exist_ok=True); open(OUT, 'w', encoding='utf-8').write(text)
    print(f'{len(matches)} matches, {len(clubs)} clubs, {len(problems)} problems')


if __name__ == '__main__':
    main()
