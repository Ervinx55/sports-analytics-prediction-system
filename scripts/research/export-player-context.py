"""Convert local 2027 stats partitions from basketball-data.billmill.org to JSON."""
import json
import sys
from pathlib import Path

import duckdb


def extract(folder):
    fields = {
        "schedule": "game_id, epoch_ms(start_time) tip, home_team_id, away_team_id",
        "player_seasons": "player_id, name",
        "injury_report": "game_id, player_id, team_id, epoch_ms(report_time) stamp, status",
        "team_game_logs": "game_id, team_id, pts, pace, fga, fgm, ast, reb, poss",
        "player_game_logs": (
            "game_id, player_id, team_id, min as mp, fga, fgm, fg3a, fg3m, "
            "fta, ftm, pts, reb, ast, tov, poss"
        ),
    }
    result = {}
    for name, columns in fields.items():
        source = duckdb.read_parquet(str(folder / (name + ".pq")))
        if name != "player_seasons":
            source = source.filter("game_id like '002%'")
        selected = source.project(columns)
        result[name] = [dict(zip(selected.columns, row)) for row in selected.fetchall()]
    return result


if __name__ == "__main__":
    json.dump(extract(Path(sys.argv[1])), sys.stdout, allow_nan=False)

