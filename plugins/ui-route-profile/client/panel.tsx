// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';
import { useId } from 'react';
import type { Messages } from './i18n/index.ts';
import { stretchesOf } from './profile-data.ts';

/** The drawing area in SVG units, stretched to the container; the room above is the summits' pins. */
const WIDTH = 100;
const HEIGHT = 100;
const TOP = 16;
const FOOT = 4;
/** m of rise that fill the height at least, so a flat route stays flat. */
const FULL_RISE = 300;

/** The elevations from start to end, filling the container, with a pin on each categorised summit. */
export function PanelProfile({
  offer,
  text,
}: {
  readonly offer: RouteOffer;
  readonly text: Messages;
}) {
  const fill = useId();
  const stretches = stretchesOf(offer);
  const first = stretches[0];
  const end = stretches.at(-1)?.to;
  if (!first || !end) return null;
  const points = [
    { at: 0, elevation: first.low },
    ...stretches.map(({ to, high }) => ({ at: to, elevation: high })),
  ];
  const elevations = points.map(({ elevation }) => elevation);
  const low = Math.min(...elevations);
  const span = Math.max(Math.max(...elevations) - low, FULL_RISE);
  const x = (at: number) => (at / end) * WIDTH;
  const y = (elevation: number) =>
    HEIGHT - FOOT - ((elevation - low) / span) * (HEIGHT - FOOT - TOP);
  const line = points.map(({ at, elevation }) => `${x(at)},${y(elevation)}`).join(' ');
  const summits = (offer.climbs ?? []).filter((climb) => climb.end <= end);
  return (
    <div
      style={{ position: 'relative', width: '100%', height: '100%', color: 'var(--ridrs-accent)' }}
    >
      <svg
        role="img"
        aria-label={text.profileOf(offer.title)}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        style={{ display: 'block', width: '100%', height: '100%' }}
      >
        <defs>
          <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity={0.75} />
            <stop offset="1" stopColor="currentColor" stopOpacity={0.25} />
          </linearGradient>
        </defs>
        <polygon points={`0,${HEIGHT} ${line} ${WIDTH},${HEIGHT}`} fill={`url(#${fill})`} />
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {summits.map((climb) => (
          <line
            key={climb.end}
            x1={x(climb.end)}
            x2={x(climb.end)}
            y1={y(climb.summit) - TOP + 4}
            y2={HEIGHT}
            stroke="var(--ridrs-text)"
            strokeOpacity={0.6}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {/* Outside the stretched drawing, so the pins' heads stay round. */}
      {summits.map((climb) => (
        <span
          key={climb.end}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: `${x(climb.end)}%`,
            top: `${y(climb.summit) - TOP + 4}%`,
            width: 7,
            height: 7,
            margin: '-3.5px 0 0 -3.5px',
            borderRadius: '50%',
            background: 'var(--ridrs-text)',
          }}
        />
      ))}
    </div>
  );
}
