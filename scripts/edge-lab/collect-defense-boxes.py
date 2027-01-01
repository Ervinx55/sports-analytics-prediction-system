"""Run from an empty, private replay directory. Public ESPN data only."""
import concurrent.futures,subprocess,json,time,os
base='https://site.api.espn.com/apis/site/v2/sports/basketball/nba/'
def fetch(pair):
 path,url=pair
 if os.path.exists(path):return
 try:
  d=json.loads(subprocess.check_output(['curl','--compressed','-fs','--max-time','12',base+url]))
  if path.startswith("sched"):
   d={"events":[{"id":x["id"],"date":x["date"],"competitions":[{"status":{"type":{"completed":x["competitions"][0]["status"]["type"]["completed"]}}}]} for x in d["events"]]}
  else:
   teams=d['boxscore']['players']
   assert len(teams)==2 and d['header']['competitions'][0]['status']['type']['completed']
   d={'date':d['header']['competitions'][0]['date'],'players':[[t['team']['id'],a['athlete']['id'],a['athlete'].get('position',{}).get('abbreviation'),a.get('starter'),dict(zip(s['labels'],a['stats']))] for t in teams for s in t['statistics'] for a in s['athletes'] if a.get('stats')]}
  json.dump(d,open(path,'w'))
 except (ValueError,KeyError,IndexError,AssertionError,subprocess.CalledProcessError):print('missing',path,flush=True)
 time.sleep(.3)
with concurrent.futures.ThreadPoolExecutor(6) as pool:
 list(pool.map(fetch,[('sched'+str(i),'teams/'+str(i)+'/schedule?season=2027&seasontype=2') for i in range(1,31)]))
 ids={x['id'] for i in range(1,31) if os.path.exists('sched'+str(i)) for x in json.load(open('sched'+str(i)))['events'] if x['date']<'2027-01-01T12' and x['competitions'][0]['status']['type']['completed']}
 print(len(ids),flush=True)
 list(pool.map(fetch,[('g'+i,'summary?event='+i) for i in sorted(ids,reverse=True)]))
