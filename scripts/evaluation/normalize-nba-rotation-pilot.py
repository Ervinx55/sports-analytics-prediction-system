import json,pathlib,datetime,re,sys,hashlib

# Inputs: ScoreboardV3 and BoxScoreTraditionalV3 files fetched from the NBA.
root=pathlib.Path(sys.argv[1]); receipts={}
rows=[]; rejected=[]
dates=[datetime.date(2026,10,21)+datetime.timedelta(days=i) for i in range(20)]
expected=0
for date in dates:
 f=root/'scores'/f'{date:%Y%m%d}.json'
 receipts['scores/'+f.name]=hashlib.sha256(f.read_bytes()).hexdigest()
 s=json.loads(f.read_text())['scoreboard']; assert s['gameDate']==date.isoformat()
 for g in s['games']:
  if not g['gameId'].startswith('00226'):continue
  expected+=1
  n=g['gameId']
  try:
   assert g['gameStatus']==3
   box_file=root/'boxes'/f'{n}.json'
   receipts['boxes/'+box_file.name]=hashlib.sha256(box_file.read_bytes()).hexdigest()
   box=json.loads(box_file.read_text())['boxScoreTraditional']
   assert box['gameId']==n
   row={'id':n,'date':date.isoformat()}
   for side in ['home','away']:
    b=box[side+'Team']; sch=g[side+'Team']
    assert b['teamId']==sch['teamId']
    assert b['statistics']['points']==sch['score']
    total=0; ps=[]
    for p in b['players']:
     m=p['statistics']['minutes']
     if m=='': assert p['comment']; continue
     assert re.fullmatch(r'\d{1,2}:(?:[0-5]\d|60)',m),m
     a,z=map(int,m.split(':')); secs=a*60+z; total+=secs
     ps.append({'id':str(p['personId']),'minutes':secs/60})
    # The NBA feed occasionally serializes a rounded minute as N:60.
    # The conversion above naturally carries it; reconcile team time anyway.
    a,z=map(int,b['statistics']['minutes'].split(':'))
    assert abs(a*60+z-total)<=12
    row[side]={'id':str(b['teamId']),'points':sch['score'],'players':ps}
   rows.append(row)
  except (OSError,AssertionError,KeyError) as exc:
   rejected.append([n,repr(exc)])
assert len({x['id'] for x in rows})==len(rows)
(root/'input.json').write_text(json.dumps({'trainingThrough':'2026-11-02','games':rows}))
print(json.dumps({'expected':expected,'included':len(rows),'rejected':rejected,'inputsSha256':receipts},indent=2))
