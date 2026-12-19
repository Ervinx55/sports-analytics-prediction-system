"""Fit separate and joint adjustments to frozen injury-model residuals."""
import json
import sys
import numpy as np

with open(sys.argv[1]) as source:
    rows = [r for r in json.load(source) if r['season'] <= 2025]
train = np.array([r['season'] <= 2024 for r in rows])
x = np.array([r['context'] for r in rows])
y = np.array([r['actual'] - r['control'] for r in rows])
print('train', sum(train), 'validation', sum(~train), 'control MAE', abs(y[~train]).mean())
for name, indices in [('impact', [0, 1]), ('matchup', [2, 3]), ('travel', [4]),
                      ('combined', [0, 1, 2, 3, 4])]:
    w = np.zeros(5)
    w[indices] = np.linalg.lstsq(x[train][:, indices], y[train], rcond=None)[0].round(6)
    print(name, w.tolist(), 'validation MAE', abs(y[~train] - x[~train] @ w).mean())
