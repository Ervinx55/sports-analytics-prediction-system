"""Fit on 2021-24, compare on 2024-25. No sportsbook or test-season inputs."""
import json, numpy as np, sys
rows=[r for r in json.load(open(sys.argv[1])) if r['season']<=2025]
x=np.array([r['x'] for r in rows])
y=np.array([r['actual'] for r in rows])
train=np.array([r['season']<=2024 for r in rows])
print('train',sum(train),'validation',sum(~train))
for ix in [[0,1],[0,1,3,4,5],[0,2,3,4,5],[0,1,2,3,4,5]]:
    coeff=np.zeros(6)
    coeff[ix]=np.linalg.lstsq(x[train][:,ix],y[train],rcond=None)[0]
    err=y[~train]-x[~train]@coeff
    print(coeff.round(5),np.mean(abs(err)),np.sqrt(np.mean(err**2)))
print('baseline',np.mean(abs(y[~train]-2-x[~train,1])))
