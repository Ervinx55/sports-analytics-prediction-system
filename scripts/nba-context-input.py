"""Attach venue and final team stats to the dated NBA rotation archive."""
import json
import pathlib
import sys
import duckdb

folder = pathlib.Path(sys.argv[1])
with open(sys.argv[2]) as source:
    games = {g['id']: g for g in json.load(source)}
for year in range(2022, 2028):
    stats = duckdb.execute("""
      select s.game_id,s.game_date,s.arena_city,t.team_id,t.pts,t.poss,t.fga,t.fgm,
             t.fg3a,t.fg3m,t.ftm,t.tov,t.oreb,t.dreb
      from read_parquet(?) s join read_parquet(?) t using(game_id,game_date,season)
      where s.game_id like '002%' and s.game_date < date '2026-12-19'
      order by s.game_date,s.game_id,t.team_id
    """, [str(folder / f'schedule{year}.parquet'),
          str(folder / f'team_game_logs{year}.parquet')]).fetchall()
    for gid, date, city, team, *values in stats:
        game = games[gid]
        box = game.setdefault('stats', {})
        if team in box or team not in game['teams'] or game['date'] != date.isoformat():
            raise ValueError('Mismatched game or duplicate team')
        game['city'] = city
        box[team] = dict(zip('pts poss fga fgm threeA threeM ftm tov orb drb'.split(), values, strict=True))
if any(len(g.get('stats', {})) != 2 for g in games.values()):
    raise ValueError('Incomplete final')
print(json.dumps(list(games.values()), allow_nan=False))
