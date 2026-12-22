// SPDX-License-Identifier: AGPL-3.0-or-later

import { canDrawMap, MAP_ATTRIBUTION } from '@ridrs/ui-preview';
import { useMemo, useState } from 'react';
import { LiveMap } from './live-map.tsx';
import { MAX_POINTS } from './map-projection.ts';
import {
  fitPlaces,
  indexAtDistance,
  type MeasuredPlace,
  polyline,
  riderAt,
  thin,
} from './route.ts';
import { SINGLE_LINE_TITLE, TITLE_SCRIM, WIDTH } from './route-layout.ts';

const MAP = { width: WIDTH, height: 252, pad: 18 } as const;
/** What shows of the map once it leans back: the plane's foot stays, its top recedes. */
const MAP_VIEW = 178;
/** The lines of the map's ground grid; below the plane's foot it goes on under the profile. */
const GRID_X = [0, 1, 2, 3, 4, 5, 6].map((i) => (i * MAP.width) / 6);
const GRID_STEP = MAP.height / 4;
const gridY = (under: number) =>
  Array.from({ length: Math.floor((MAP.height + under) / GRID_STEP) + 1 }, (_, i) => i * GRID_STEP);
/** How much the map leans back, as if seen from above and behind. */
const TILT = 'perspective(420px) rotateX(38deg)';

/**
 * A scrim at the foot of the map, where it goes on behind the elevation profile: it darkens the
 * map gently towards the box's lower edge, so the profile and the distance read on it, without an
 * edge where the map ends and the profile begins.
 */
const PROFILE_SCRIM =
  'linear-gradient(180deg, transparent 0%, rgb(8 13 22 / .62) 25%, rgb(8 13 22 / .8) 55%, rgb(8 13 22 / .96) 100%)';

function MapProfileScrim({ under }: { readonly under: number }) {
  if (under <= 0) return null;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 'auto 0 0 0',
        height: under + 46,
        background: PROFILE_SCRIM,
        pointerEvents: 'none',
      }}
    />
  );
}

function MapTitleScrim({ title }: { readonly title: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: '0 0 auto 0',
        display: 'flex',
        alignItems: 'center',
        padding: '12px 42px 30px 14px',
        background: TITLE_SCRIM,
        pointerEvents: 'none',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <span data-testid="route-title" style={SINGLE_LINE_TITLE}>
          {title}
        </span>
      </div>
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 16 16"
        style={{ position: 'absolute', right: 14, top: 14, opacity: 0.8 }}
      >
        <path
          d="M2 6V2H6 M10 2H14V6 M14 10V14H10 M6 14H2V10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/**
 * The track alone, without a map: full-bleed across the top of `route-box`, on a plane leaning
 * back, its ground going on `under` px below the plane's foot, behind the profile. Where no map
 * can be drawn (no WebGL, offline).
 */
function TrackMap({
  track,
  position,
  under,
}: {
  readonly track: readonly MeasuredPlace[];
  readonly position?: MeasuredPlace;
  readonly under: number;
}) {
  const shown = useMemo(() => thin(track, MAX_POINTS), [track]);
  // Reserve the bottom of the tilted plane for the distance on high profiles.
  const project = useMemo(
    () => fitPlaces(shown, MAP.width, MAP.height - (under ? 34 : 0), MAP.pad),
    [shown, under],
  );
  const points = useMemo(() => shown.map(project), [shown, project]);
  const here = position ? indexAtDistance(shown, position.distance) : undefined;
  const trackLine = useMemo(() => polyline(points), [points]);
  const ridden = useMemo(
    () => (here === undefined ? '' : polyline(points.slice(0, here + 1))),
    [points, here],
  );
  const tip = here === undefined ? undefined : points[here];
  // Stay exactly on the drawn line, even when the overview omits intermediate vertices.
  const at = position ? riderAt(shown, position.distance) : undefined;
  const rider = at ? project(at) : undefined;

  return (
    <div
      data-tilt=""
      style={{
        transform: TILT,
        transformOrigin: `50% ${MAP.height}px`,
        marginTop: MAP_VIEW - MAP.height,
      }}
    >
      <svg
        viewBox={`0 0 ${MAP.width} ${MAP.height + under}`}
        width="100%"
        height={MAP.height + under}
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        {GRID_X.map((x) => (
          <line
            key={`x${x}`}
            x1={x}
            y1={0}
            x2={x}
            y2={MAP.height + under}
            stroke="rgb(255 255 255 / .06)"
          />
        ))}
        {gridY(under).map((y) => (
          <line key={`y${y}`} x1={0} y1={y} x2={MAP.width} y2={y} stroke="rgb(255 255 255 / .06)" />
        ))}
        <polyline
          data-testid="route-track"
          points={trackLine}
          fill="none"
          stroke="rgb(241 245 249 / .86)"
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {here !== undefined && here > 0 ? (
          <polyline
            data-testid="route-ridden"
            points={ridden}
            fill="none"
            stroke="var(--ridrs-accent)"
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {rider && tip ? (
          <line
            data-testid="route-ridden-tip"
            x1={tip.x}
            y1={tip.y}
            x2={rider.x}
            y2={rider.y}
            stroke="var(--ridrs-accent)"
            strokeWidth={3.5}
            strokeLinecap="round"
          />
        ) : null}
        {rider ? (
          <g
            data-testid="route-rider"
            style={{
              transformBox: 'fill-box',
              transformOrigin: 'center',
              transform: 'scaleY(1.6)',
            }}
          >
            <circle cx={rider.x} cy={rider.y} r={12} fill="rgb(204 255 0 / .24)" />
            <circle
              cx={rider.x}
              cy={rider.y}
              r={6}
              fill="var(--ridrs-accent)"
              stroke="#080d16"
              strokeWidth={2}
            />
          </g>
        ) : null}
      </svg>
    </div>
  );
}

/**
 * The map of the route: a real map leaning back where the page can draw one (ADR 0097), else the
 * track alone, bleeding flush to the top, left and right edges of `route-box`. It goes on `under`
 * px further down, as the background of the elevation profile laid over it.
 */
export function RouteMap({
  track,
  title,
  position,
  under,
  onExpand,
  expandLabel,
}: {
  readonly track: readonly MeasuredPlace[];
  readonly title: string;
  readonly position?: MeasuredPlace;
  readonly under: number;
  readonly onExpand?: (() => void) | undefined;
  readonly expandLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  const interactive = onExpand !== undefined;
  const live = useMemo(() => interactive && canDrawMap(), [interactive]);
  const showLive = live && !failed;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: The ride handles the map shortcut at document level, including when the HUD has no focus.
    <div
      data-testid="route-map"
      data-map={showLive ? 'live' : 'track'}
      title={onExpand && expandLabel}
      data-under={under}
      onClick={onExpand}
      style={{
        position: 'relative',
        height: MAP_VIEW + under,
        overflow: 'hidden',
        background: `radial-gradient(95% 85% at 50% ${MAP_VIEW}px, rgb(30 52 88 / .34), transparent)`,
        pointerEvents: 'auto',
        cursor: 'pointer',
      }}
    >
      {showLive ? (
        <LiveMap
          track={track}
          {...(position ? { position } : {})}
          height={MAP_VIEW + under}
          cover={under}
          onFail={() => setFailed(true)}
        />
      ) : (
        <TrackMap track={track} {...(position ? { position } : {})} under={under} />
      )}
      <MapProfileScrim under={under} />
      <MapTitleScrim title={title} />
      {showLive ? (
        <span
          style={{
            position: 'absolute',
            // In the strip below the profile's drawing.
            left: 12,
            bottom: 3,
            fontSize: 'var(--ridrs-size-label)',
            lineHeight: 1.2,
            // Required by the data's licences, so it stays legible, but recedes behind the profile.
            color: 'rgb(241 245 249 / .72)',
            textShadow: '0 1px 2px rgb(0 0 0 / .5)',
          }}
        >
          {MAP_ATTRIBUTION}
        </span>
      ) : null}
    </div>
  );
}
