"""Extracts the gradient windows of a GPX of the Amalfi ride for the freewheel study: the gradient
over 100 m (elevation smoothed over 21 m) at 1 m spacing, 5000 m per window, written with the
path, the SHA-256 and the size of the source, so that the fixture can be reproduced.

    python extract-gpx.py <source.gpx> <out.json> [descent climb rolling mixed]   (offsets in m)

The first study (commit 5def91a) used `rides/IT_Driving_the_Amalfi_Coast/IT_Driving_the_Amalfi_Coast.gpx`,
the corrected GPX of 2026-11-15; that file and its folder no longer exist and the user has not said
where the corrected GPX went. The fixtures now come from `videos/amalfi-feedback/amalfi-strava.gpx`
(2486 points), with `~/Downloads/IT_Driving_the_Amalfi_Coast.gpx` (2026-11-15 18:09, 7598 points,
a candidate for the corrected one, identity not confirmed) as a cross-check. Needs numpy."""
import hashlib, json, math, os, re, sys
import numpy as np

source, out = sys.argv[1], sys.argv[2]
offsets = [int(v) for v in sys.argv[3:7]] or [49000, 43000, 18000, 30000]
names = ['gpx-descent', 'gpx-climb', 'gpx-rolling', 'gpx-mixed']
raw = open(source, 'rb').read()
text = raw.decode('utf-8')
pts = re.findall(r'<trkpt lat="([-\d.]+)" lon="([-\d.]+)">\s*<ele>([-\d.]+)</ele>', text)
pos = [(float(a), float(b)) for a, b, _ in pts]
ele = np.array([float(c) for _, _, c in pts])

def haversine(a, b):
    r = 6371000
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dl, dp = math.radians(b[1] - a[1]), p2 - p1
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))

dist = [0.0]
for i in range(1, len(pos)):
    dist.append(dist[-1] + haversine(pos[i - 1], pos[i]))
x = np.arange(0, dist[-1], 1.0)
e = np.interp(x, np.array(dist), ele)
es = np.convolve(e, np.ones(21) / 21, mode='same')
g = np.zeros_like(x)
g[50:-50] = (es[100:] - es[:-100]) / 100
windows = {n: [round(float(v), 4) for v in g[o:o + 5000]] for n, o in zip(names, offsets)}
json.dump({'source': {'path': source.replace(os.path.expanduser('~'), '~'), 'sha256': hashlib.sha256(raw).hexdigest(), 'points': len(pts), 'lengthM': round(dist[-1], 1), 'offsetsM': dict(zip(names, offsets))}, 'windows': windows}, open(out, 'w'), separators=(',', ':'))
for n, v in windows.items():
    print(n, 'min', min(v), 'max', max(v), 'mean', round(sum(v) / len(v), 4))
