"""Match archived opening handicaps to the exact book used by the #177 replay."""
import json
import pathlib
import sys
import duckdb

folder = pathlib.Path(sys.argv[1])
with open(sys.argv[2]) as source:
    games = json.load(source)
with open(sys.argv[3]) as source:
    fallback = {r['eventId']: r for r in json.load(source)}
with open(sys.argv[4]) as source:
    schedule = {g['id']: g for g in json.load(source)}

openers = {}
for year in (2026, 2027):
    for event, home, away, book, line in duckdb.execute("""
        select game_id,home_team_id,away_team_id,provider_id,open_spread
        from read_parquet(?) where provider_id in ('100','58') and season=?
    """, [str(folder / f'betting_lines{year}.parquet'), year]).fetchall():
        key = (event, home, away, book)
        if key in openers:
            raise ValueError('Ambiguous opener')
        openers[key] = line

rows = []
for game in games:
    if game['season'] < 2026:
        continue
    gid = game['eventId']
    meta = schedule[gid]
    if (game['home'], game['away'], game['date']) != (meta['home'], meta['away'], meta['date']):
        raise ValueError('Schedule mismatch')
    if game['provider'] != '100':
        raise ValueError('Expected DraftKings first')
    quote = game if all(game[k] is not None for k in ('close','homeOdds','awayOdds')) else fallback[gid]
    if any(quote[k] != game[k] for k in ('home','away','date','season','actual')):
        raise ValueError('Inconsistent fallback')
    key = (gid, game['home'], game['away'], quote['provider'])
    rows.append({**game, **{k: quote[k] for k in ('provider','close','homeOdds','awayOdds')},
                 'open': openers.get(key), 'start': meta['start'], 'published': meta.get('published')})
print(json.dumps(rows, allow_nan=False))
