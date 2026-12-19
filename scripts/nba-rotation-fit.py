"""Regress schedule residuals on rotation-only and rotation plus availability deltas."""
import json
import sys
import numpy as np

with open(sys.argv[1]) as f:
    rows = [r for r in json.load(f) if r['season'] <= 2025 and r['z'] is not None]
train = np.array([r['season'] <= 2024 for r in rows])
x = np.array([r['z'] for r in rows])
y = np.array([r['actual'] - r['schedule'] for r in rows])
print('train', sum(train), 'validation', sum(~train), 'schedule MAE', abs(y[~train]).mean())
for n in (2, 4):
    weights = np.linalg.lstsq(x[train, :n], y[train], rcond=None)[0].round(5)
    print(weights, 'validation MAE', abs(y[~train] - x[~train, :n] @ weights).mean())
