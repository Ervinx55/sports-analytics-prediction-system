"""Read-only diagnostic. Input is a local export as described in the study notes."""
import json, sys
from collections import defaultdict, Counter
from datetime import datetime, timedelta
from pathlib import Path
from functools import lru_cache
from statistics import mean
from zoneinfo import ZoneInfo

root = Path(sys.argv[1])
rows = [json.loads(line) for line in (root/'rows').read_text().splitlines()]
parse = datetime.fromisoformat
central = ZoneInfo('America/Chicago')
def day(stamp):
    return parse(stamp).astimezone(central).date()
def group(pos):
    return {'C':'C','G':'G','F':'F','PF':'F','SG':'G','PG':'G','SF':'F'}.get(pos)
def value(stats, market):
    return int(stats[market].split('-')[0])
# Current-game player positions and outcomes are never features.
schedule = {}
for index in range(1,31):
    for event in json.loads((root/f'sched{index}').read_text())['events']:
        if event['competitions'][0]['status']['type']['completed']:
            schedule[event['id']] = event['date']
boxes = {}
last_day=max(day(r[11]) for r in rows)
for gid, stamp in schedule.items():
    if day(stamp)>last_day:continue
    b = json.loads((root/('g'+gid)).read_text())
    assert parse(stamp)==parse(b['date'])
    assert len({p[0] for p in b['players']})==2
    boxes[gid] = b

@lru_cache(None)
def history(cutoff):
    opponents = defaultdict(list)
    roles = {}
    for gid,b in sorted(boxes.items(), key=lambda x:x[1]['date']):
        if day(b['date'])>=cutoff:continue
        teams = {p[0] for p in b['players']}
        for t in teams:
            slots = defaultdict(list)
            for team,player,pos,_,stats in b['players']:
                if team==t or not stats['MIN'].isdigit() or int(stats['MIN'])<=0:continue
                roles[team,player] = group(pos)
                slots[group(pos)].append(stats)
            opponents[t].append(slots)
    return opponents,roles

@lru_cache(None)
def ranks(cutoff,pos,stat,n):
    opponents,_ = history(cutoff)
    means = {}
    for t,games in opponents.items():
        if len(games)<10:continue
        values=[value(s,stat) for game in games[-n:] for s in game[pos]]
        if values:means[t]=mean(values)
    if len(means)!=30:return {}
    return {t:1+sum(other<v for other in means.values()) for t,v in means.items()}

def report(sample):
    return dict(n=len(sample),wins=sum(w for w,_,_,_ in sample),
                profit=round(sum(x for _,x,_,_ in sample),3),
                roi=round(mean(x for _,x,_,_ in sample)*100,2) if sample else None)

excluded=Counter()
all_rows=[]
buckets=defaultdict(list)
seen=set()
for gid,player,team,stat,side,line,over,under,p,actual,at,tip,oa,ua in rows:
    key=(gid,player,stat,line)
    assert key not in seen
    seen.add(key)
    if not(max(parse(oa),parse(ua))<=parse(at)<parse(tip)):
        excluded['timing']+=1;continue
    target=boxes[gid]
    if parse(target['date'])!=parse(tip):excluded['tip mismatch']+=1;continue
    rivals={a[0] for a in target['players']}-{team}
    assert len(rivals)==1
    rival=rivals.pop()
    # Leave an entire intervening local day for late finishes and box updates.
    cutoff=day(at)-timedelta(days=1)
    pos=history(cutoff)[1].get((team,player))
    if not pos:excluded['missing prior position']+=1;continue
    split=[ranks(cutoff,pos,stat,n).get(rival) for n in (0,10,5)]
    if None in split:excluded['incomplete ranking']+=1;continue
    if actual==line:excluded['push']+=1;continue
    if side=='PASS' and p==.5:excluded['neutral']+=1;continue
    is_over=p>.5 if side=='PASS' else side=='OVER'
    odds=over if is_over else under
    win=(actual>line)==is_over
    units=(odds/100 if odds>0 else -100/odds) if win else -1
    risk=min(split) if is_over else 31-max(split)
    result=(win,units,risk,side)
    all_rows.append(result)
    if side=='PASS':
        buckets[str(day(tip))].append(result)
        buckets[pos].append(result)
print(len(rows),'input',len(boxes),'boxes',dict(excluded))
for label,subset in [('V3 selections',[r for r in all_rows if r[3]!='PASS']),
                     ('Hypothetical PASS directions',[r for r in all_rows if r[3]=='PASS'])]:
    for k in (0,3,5,7):
        print(label,k,report([r for r in subset if r[2]>k]))

for label,subset in sorted(buckets.items()):
    print(label,'baseline',report(subset),'kept',report([r for r in subset if r[2]>5]))
