"""Writes recording-ratios.json: pedal speed (cadence x virtual gear ratio x 2.105 m) over the
virtual speed [ratio, virtual speed m/s], per second of the SIM part of the Amalfi ride of 2026-11-15, at 100 W and more,
by terrain (flat |g| < 1 %, climbing > 2 %, descending < -2 %). Needs the investigation's data
(experiments/trainer-resistance/data) and numpy; run it from experiments/trainer-resistance."""
import json
import numpy as np
from load import table, SIM_END, WHEEL

T, b, s, f, c = table()
t, v, cad, P, R, g = T['t'], T['v'], T['cadence'], T['power'], T['ratio'], T['grad']
ratio = cad / 60 * R * WHEEL / np.maximum(v, 0.5)
ok = (t < SIM_END) & (P >= 100) & (v > 1) & np.isfinite(ratio)
out = {name: [[round(float(r), 2), round(float(w), 1)] for r, w in zip(ratio[ok & mask], v[ok & mask])]
       for name, mask in (('flat', np.abs(g) < 0.01), ('climbing', g > 0.02), ('descending', g < -0.02))}
json.dump(out, open('recording-ratios.json', 'w'), separators=(',', ':'))
