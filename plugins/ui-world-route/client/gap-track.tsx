// SPDX-License-Identifier: AGPL-3.0-or-later
import { placeAt, type Track } from '@ridrs/ride';

/** A north-up view of the ridden line on systems without a 3D renderer.
 * Work in local metres around the rider, independent of the length of the gap. */
export function GapTrack({
  track,
  distance,
  end,
}: {
  track: Track;
  distance: number;
  end: number;
}) {
  const centre = placeAt(track, distance);
  const xScale = 111195 * Math.cos((centre.latitude * Math.PI) / 180);
  function point(m: number) {
    const p = placeAt(track, m);
    return [
      (p.longitude - centre.longitude) * xScale,
      (centre.latitude - p.latitude) * 111195,
    ] as const;
  }
  function line(a: number, b: number) {
    const points = [];
    for (let m = a; m < b; m += 2) points.push(point(m));
    return [...points, point(b)].join(' ');
  }
  const to = Math.min(distance + 250, track.length);
  const [x, y] = point(end);
  return (
    <svg
      data-testid="gap-track"
      aria-hidden="true"
      // Keep the rider left of the message and above the lower-left actions.
      preserveAspectRatio="xMinYMid meet"
      viewBox="-100 -184 400 320"
      width="100%"
      height="100%"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      <polyline
        stroke="var(--ridrs-text-muted)"
        opacity=".42"
        strokeWidth="9"
        points={line(Math.max(0, distance - 250), to)}
      />
      <polyline stroke="var(--ridrs-info)" strokeWidth="4" points={line(distance, to)} />
      <polyline
        stroke="var(--ridrs-warn)"
        strokeWidth="4"
        points={line(distance, Math.min(end, to))}
      />
      {end <= to ? <circle cx={x} cy={y} r="4" fill="var(--ridrs-warn)" /> : null}
      <circle r="6" fill="var(--ridrs-accent)" stroke="var(--ridrs-surface)" strokeWidth="2" />
    </svg>
  );
}
