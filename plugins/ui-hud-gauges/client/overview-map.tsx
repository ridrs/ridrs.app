// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Language, RideWorld, WorldPosition } from '@ridrs/contracts';
import type { TrackPosition } from '@ridrs/ride';
import { canDrawMap, MAP_ATTRIBUTION } from '@ridrs/ui-preview';
import { formatDecimal, localizeNumber } from '@ridrs/ui-sdk';
import { type MouseEvent, memo, useMemo, useState } from 'react';
import { HUD_PANEL_GLASS } from './hud-style.ts';
import { BigLiveMap } from './live-map.tsx';
import { BIG_MAP, MAX_POINTS, pickOverview, projectOverview } from './map-projection.ts';
import type { OtherVideoTrack } from './ride-route.ts';
import {
  indexAtDistance,
  type MeasuredPlace,
  measureTrack,
  type PickedMapTarget,
  polyline,
  thin,
} from './route.ts';
import { SINGLE_LINE_TITLE, TITLE_SCRIM } from './route-layout.ts';

const BIG_GRID_X = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (i * BIG_MAP.width) / 8);
const BIG_GRID_Y = [0, 1, 2, 3, 4, 5].map((i) => (i * BIG_MAP.height) / 5);

/**
 * North-up overview SVG fallback for the big map when WebGL or tiles are unavailable: fits the
 * ride's route (or all downloaded videos on a free ride), draws every other downloaded video route
 * underneath, and resolves pointer hovers and clicks to teleport or switch onto another video.
 */
function BigTrackMap({
  track,
  measured,
  others,
  position,
  onPick,
  onHover,
}: {
  readonly track?: TrackPosition[];
  readonly measured?: readonly MeasuredPlace[];
  readonly others: readonly OtherVideoTrack[];
  readonly position?: WorldPosition;
  readonly onPick: (picked: PickedMapTarget<RideWorld>) => void;
  readonly onHover: (picked: PickedMapTarget<RideWorld> | undefined) => void;
}) {
  const [pointing, setPointing] = useState(false);
  const shown = useMemo(() => (track ? thin(measureTrack(track), MAX_POINTS) : []), [track]);
  const { project, points, otherLines, hasTrack } = useMemo(
    () => projectOverview(shown, others),
    [shown, others],
  );
  const here = position && shown.length > 0 ? indexAtDistance(shown, position.distance) : undefined;
  const rider = position && hasTrack ? project(position) : undefined;

  const pickFrom = (event: MouseEvent<HTMLDivElement>) =>
    hasTrack
      ? pickOverview(event, event.currentTarget.getBoundingClientRect(), project, measured, others)
      : undefined;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: Picking a point needs pointer coordinates on the projected track.
    <div
      data-testid="route-big-map-canvas"
      data-map="track"
      onMouseMove={(event) => {
        const hit = pickFrom(event);
        setPointing(hit !== undefined);
        onHover(hit);
      }}
      onMouseLeave={() => {
        setPointing(false);
        onHover(undefined);
      }}
      onClick={(event) => {
        if (event.button !== 0) return;
        const hit = pickFrom(event);
        if (hit) onPick(hit);
      }}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        cursor: pointing ? 'pointer' : 'default',
        background: 'radial-gradient(85% 85% at 50% 55%, rgb(30 52 88 / .34), rgb(8 13 22 / .72))',
      }}
    >
      <svg
        viewBox={`0 0 ${BIG_MAP.width} ${BIG_MAP.height}`}
        width="100%"
        height="100%"
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        {BIG_GRID_X.map((x) => (
          <line
            key={`bx${x}`}
            x1={x}
            y1={0}
            x2={x}
            y2={BIG_MAP.height}
            stroke="rgb(255 255 255 / .05)"
          />
        ))}
        {BIG_GRID_Y.map((y) => (
          <line
            key={`by${y}`}
            x1={0}
            y1={y}
            x2={BIG_MAP.width}
            y2={y}
            stroke="rgb(255 255 255 / .05)"
          />
        ))}
        {otherLines.map((video) => (
          <polyline
            key={video.id}
            data-testid="route-other-video"
            data-route={video.id}
            points={video.points}
            fill="none"
            stroke="var(--ridrs-info)"
            strokeOpacity={0.78}
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {points.length > 1 ? (
          <polyline
            data-testid="route-track"
            points={polyline(points)}
            fill="none"
            stroke="rgb(255 255 255 / .78)"
            strokeWidth={3.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {here !== undefined && here > 0 ? (
          <polyline
            data-testid="route-ridden"
            points={polyline(points.slice(0, here + 1))}
            fill="none"
            stroke="var(--ridrs-accent)"
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {rider ? (
          <g data-testid="route-rider">
            <circle cx={rider.x} cy={rider.y} r={9} fill="rgb(204 255 0 / .24)" />
            <circle
              cx={rider.x}
              cy={rider.y}
              r={5}
              fill="var(--ridrs-accent)"
              stroke="rgb(8 13 22)"
              strokeWidth={2}
            />
          </g>
        ) : null}
      </svg>
    </div>
  );
}

/**
 * The maximized route map over the HUD (ADR 0179): shows the ride's route alongside all other
 * downloaded video routes on the device, with click-to-teleport and click-to-switch-video.
 */
export const BigRouteMap = memo(function BigRouteMap({
  title,
  track,
  measured,
  others,
  position,
  language,
  closeLabel,
  otherVideosLabel,
  onPick,
  onClose,
}: {
  readonly title: string;
  readonly track?: TrackPosition[];
  readonly measured?: readonly MeasuredPlace[];
  readonly others: readonly OtherVideoTrack[];
  readonly position?: WorldPosition;
  readonly language: Language;
  readonly closeLabel: string;
  readonly otherVideosLabel: string;
  readonly onPick: (picked: PickedMapTarget<RideWorld>) => void;
  readonly onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<PickedMapTarget<RideWorld>>();
  const live = useMemo(() => canDrawMap(), []);
  const showLive = live && !failed;
  const km = (meters: number) => `${localizeNumber(formatDecimal(meters / 1000, 1), language)} km`;
  const hoverLabel =
    hover === undefined
      ? undefined
      : hover.kind === 'active'
        ? `${title} · ${km(hover.distance)}`
        : `${hover.title} · ${km(hover.distance)}`;

  return (
    <section
      data-testid="route-big-map"
      aria-label={title}
      style={{
        ...HUD_PANEL_GLASS,
        position: 'absolute',
        top: 'var(--ridrs-hud-inset-top)',
        left: 16,
        right: 16,
        bottom: 'var(--ridrs-hud-inset-bottom-right, 88px)',
        zIndex: 20,
        boxSizing: 'border-box',
        overflow: 'hidden',
        pointerEvents: 'auto',
      }}
    >
      {showLive ? (
        <div
          data-testid="route-big-map-canvas"
          data-map="live"
          style={{ position: 'absolute', inset: 0 }}
        >
          <BigLiveMap
            others={others}
            onPick={onPick}
            onHover={setHover}
            onFail={() => setFailed(true)}
            {...(track ? { track } : {})}
            {...(measured ? { measured } : {})}
            {...(position ? { position } : {})}
          />
        </div>
      ) : (
        <BigTrackMap
          others={others}
          onPick={onPick}
          onHover={setHover}
          {...(track ? { track } : {})}
          {...(measured ? { measured } : {})}
          {...(position ? { position } : {})}
        />
      )}
      <div
        style={{
          position: 'absolute',
          inset: '0 0 auto 0',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '10px 14px 28px',
          background: TITLE_SCRIM,
          pointerEvents: 'none',
        }}
      >
        <span data-testid="route-title" style={SINGLE_LINE_TITLE}>
          {title}
        </span>
        {hoverLabel ? (
          <span
            data-testid="route-map-hover"
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--ridrs-radius)',
              background: 'rgb(8 13 22 / .76)',
              color: 'var(--ridrs-text)',
              fontFamily: 'var(--ridrs-font-mono)',
              fontSize: 'var(--ridrs-size-small)',
              whiteSpace: 'nowrap',
            }}
          >
            {hoverLabel}
          </span>
        ) : null}
        {others.length > 0 ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 'var(--ridrs-size-small)',
              color: 'var(--ridrs-text-muted)',
              whiteSpace: 'nowrap',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 12,
                height: 3,
                borderRadius: 'var(--ridrs-radius)',
                background: 'var(--ridrs-info)',
              }}
            />
            {otherVideosLabel}
          </span>
        ) : null}
        <button
          type="button"
          data-testid="route-map-close"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
          style={{
            width: 32,
            height: 32,
            borderRadius: 'var(--ridrs-radius-pill, 999px)',
            border: '1px solid rgb(255 255 255 / .18)',
            background: 'rgb(8 13 22 / .64)',
            color: 'var(--ridrs-text)',
            fontSize: 'var(--ridrs-size-body)',
            lineHeight: 1,
            display: 'grid',
            placeItems: 'center',
            cursor: 'pointer',
            pointerEvents: 'auto',
          }}
        >
          ×
        </button>
      </div>
      {showLive ? (
        <span
          style={{
            position: 'absolute',
            left: 10,
            bottom: 6,
            fontSize: 'var(--ridrs-size-label)',
            lineHeight: 1.2,
            color: 'rgb(255 255 255 / .42)',
            textShadow: '0 1px 2px rgb(0 0 0 / .5)',
            pointerEvents: 'none',
          }}
        >
          {MAP_ATTRIBUTION}
        </span>
      ) : null}
    </section>
  );
});
