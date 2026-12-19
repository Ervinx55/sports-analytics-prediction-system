"""Prepare a private replay file from llimllib/nba_data season partitions. Requires duckdb."""
import json, sys, pathlib, hashlib
import duckdb

folder=pathlib.Path(sys.argv[1])
provider=sys.argv[2] if len(sys.argv)>2 else '100'
if provider not in ('100','58'): raise ValueError('Expected DraftKings 100 or ESPN BET 58')
rows=[]
for season in range(2022,2028):
    logs=folder/f'team_game_logs{season}.parquet'
    odds=folder/f'betting_lines{season}.parquet'
    for file in (logs,odds):
        print(file.name,hashlib.sha256(file.read_bytes()).hexdigest(),file=sys.stderr)
    # Require a reciprocal NBA log pair and an exact venue/team join. Never
    # substitute consensus or an opening price for missing closing odds.
    data=duckdb.execute("""
    with logs as (select * from read_parquet(?) where game_id like '002%' and season=?),
    lines as (select * from read_parquet(?) where provider_id=? and season=?)
    select h.game_id,h.game_date,h.team_id,a.team_id,h.pts,a.pts,
           b.close_spread,b.close_home_spread_odds,b.close_away_spread_odds
    from logs h join logs a on h.game_id=a.game_id and h.game_date=a.game_date
    and h.opp_team_id=a.team_id and a.opp_team_id=h.team_id
    left join lines b on b.game_id=h.game_id and b.home_team_id=h.team_id and b.away_team_id=a.team_id
    where h.home=true and a.home=false and h.pts!=a.pts and h.game_date<date '2026-12-19'
    order by h.game_date,h.game_id
    """,[str(logs),season,str(odds),provider,season]).fetchall()
    if len(data)!=len(set(r[0] for r in data)): raise ValueError('Duplicate game/price')
    for gid,d,h,a,hp,ap,line,ho,ao in data:
        rows.append(dict(provider=provider,season=season,eventId=gid,date=d.isoformat(),home=h,away=a,homeScore=hp,
                         awayScore=ap,close=line,homeOdds=ho,awayOdds=ao))
print(json.dumps(rows))
