"""Build dated inputs from NBA schedule, pregame reports and earlier box scores."""
import json
import pathlib
import sys
import hashlib
import duckdb

folder = pathlib.Path(sys.argv[1])
games = {}
for season in range(2022, 2028):
    schedule, injuries, logs = files = [
        folder / f'{name}{season}.parquet'
        for name in ('schedule', 'injury_report', 'player_game_logs')
    ]
    for file in files:
        print(file.name, hashlib.sha256(file.read_bytes()).hexdigest(), file=sys.stderr)
    for gid, date, start, home, away in duckdb.execute("""
        select game_id, game_date, start_time, home_team_id, away_team_id
        from read_parquet(?) where game_id like '002%' and game_date < date '2026-12-19'
        order by game_date, game_id
    """, [str(schedule)]).fetchall():
        if gid in games:
            raise ValueError('Duplicate schedule game')
        games[gid] = dict(id=gid, date=date.isoformat(), season=season, start=start.isoformat(),
                          home=home, away=away, reports={}, teams={})
    # Select ONE edition per game. Do not carry forward players from older editions.
    for gid, team, player, stamp, status in duckdb.execute("""
        select r.game_id, r.team_id, r.player_id, r.report_time, r.status
        from read_parquet(?) r join read_parquet(?) s using(game_id,game_date,season)
        where r.game_id like '002%' and r.game_date < date '2026-12-19'
          and r.report_time < s.start_time and r.report_time >= s.start_time - interval '4 hours'
        qualify r.report_time=max(r.report_time) over(partition by r.game_id)
    """, [str(injuries), str(schedule)]).fetchall():
        game = games[gid]
        game['published'] = stamp.isoformat()
        entries = game['reports'].setdefault(team, {})
        if player in entries:
            raise ValueError('Duplicate player status')
        entries[player] = status
    for gid, team, player, minutes, pts, impact, pm, date in duckdb.execute("""
        select game_id,team_id,player_id,min,pts,
          pts+.4*fgm-.7*fga-.4*(fta-ftm)+.7*oreb+.3*dreb+stl+.7*ast+.7*blk-.4*pf-tov,
          plus_minus,game_date from read_parquet(?)
        where game_id like '002%' and game_date < date '2026-12-19'
        order by game_id, team_id, player_id
    """, [str(logs)]).fetchall():
        game = games[gid]
        if game['date'] != date.isoformat() or team not in (game['home'],game['away']):
            raise ValueError('Mismatched game')
        game['teams'].setdefault(team, []).append(dict(id=player, minutes=minutes, pts=pts,
                                                        impact=float(impact), pm=pm))
print(json.dumps(list(games.values()), allow_nan=False))
