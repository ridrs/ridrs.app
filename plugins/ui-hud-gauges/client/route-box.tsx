// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityTeleportRequestedEvent,
  type Language,
  type PhysicsState,
  physicsStateEvent,
  type RouteOffer,
  type WorldPosition,
  worldPositionEvent,
} from '@ridrs/contracts';
import type { TrackPosition } from '@ridrs/ride';
import { formatDecimal, localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { type MouseEvent, useEffect, useId, useMemo, useState } from 'react';
import { HUD_PANEL_GLASS } from './hud-style.ts';
import { messages } from './i18n/index.ts';
import { canDrawMap, LiveMap, MAP_ATTRIBUTION } from './live-map.tsx';
import { useRideEntry, useRideRoute, useTrack, useTrackOffset } from './ride-route.ts';
import {
  distanceCorner,
  fitPlaces,
  indexAtDistance,
  measureTrack,
  type Point,
  polyline,
  profileOf,
  profileYAt,
  thin,
} from './route.ts';

const WIDTH = 344;
const MAP = { width: WIDTH, height: 252, pad: 18 } as const;
/** What shows of the map once it leans back: the plane's foot stays, its top recedes. */
const MAP_VIEW = 164;
const PROFILE = { width: WIDTH, height: 76 } as const;
/**
 * The strip below the elevation drawing: the map's attribution reads in it, under the profile
 * rather than over it, with a little space above.
 */
const PROFILE_FOOT = 18;
/** How far the ground's colour bands go on below the profile's drawing: through the attribution strip. */
const GROUND_BELOW = PROFILE_FOOT;
/** The drawing with the ground below it. */
const DRAWN = PROFILE.height + GROUND_BELOW;
/**
 * The ground is solid at the elevation line and eases, over this depth below it, to `GROUND_LOW`
 * of its strength. Steps of 2 px, each a copy of the line moved down, so it follows the line.
 */
const GROUND_EASE = 32;
const GROUND_LOW = 0.3;
const GROUND_STEPS = Array.from({ length: GROUND_EASE / 2 + 1 }, (_, i) => i * 2);

/** The ground from `depth` below the elevation line down to `foot`, as SVG points. */
function groundBelow(line: readonly Point[], depth: number, foot: number): string {
  const first = line[0];
  const last = line.at(-1);
  if (first === undefined || last === undefined) return '';
  const moved = line.map((point) => ({ x: point.x, y: Math.min(point.y + depth, foot) }));
  return polyline([...moved, { x: last.x, y: foot }, { x: first.x, y: foot }]);
}
/** Points of the track the map draws at most: enough for its size, cheap to redraw. */
const MAX_POINTS = 400;
/** The lines of the map's ground grid; below the plane's foot it goes on under the profile. */
const GRID_X = [0, 1, 2, 3, 4, 5, 6].map((i) => (i * MAP.width) / 6);
const GRID_STEP = MAP.height / 4;
const gridY = (under: number) =>
  Array.from({ length: Math.floor((MAP.height + under) / GRID_STEP) + 1 }, (_, i) => i * GRID_STEP);
/** How much the map leans back, as if seen from above and behind. */
const TILT = 'perspective(420px) rotateX(38deg)';

const SINGLE_LINE_TITLE = {
  display: 'block',
  minWidth: 0,
  flex: 1,
  fontSize: 'var(--ridrs-size-small)',
  fontWeight: 500,
  lineHeight: 1.3,
  color: '#f1f5f9',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  textShadow: '0 1px 3px rgb(8 13 22 / .9)',
} as const;

/**
 * A light top scrim along the full-bleed map, the route's single-line title on it: it fades out
 * over many stops (an eased curve), so no edge shows where it ends.
 */
const TITLE_SCRIM =
  'linear-gradient(180deg, rgb(8 13 22 / .56) 0%, rgb(8 13 22 / .46) 22%, rgb(8 13 22 / .3) 46%, rgb(8 13 22 / .15) 68%, rgb(8 13 22 / .05) 86%, transparent 100%)';

/**
 * A scrim at the foot of the map, where it goes on behind the elevation profile: it darkens the
 * map gently towards the box's lower edge, so the profile and the distance read on it, without an
 * edge where the map ends and the profile begins.
 */
const PROFILE_SCRIM =
  'linear-gradient(180deg, transparent 0%, rgb(8 13 22 / .14) 22%, rgb(8 13 22 / .34) 48%, rgb(8 13 22 / .52) 74%, rgb(8 13 22 / .62) 100%)';

function MapProfileScrim({ under }: { readonly under: number }) {
  if (under <= 0) return null;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 'auto 0 0 0',
        height: under + 28,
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
        padding: '9px 12px 30px',
        background: TITLE_SCRIM,
        pointerEvents: 'none',
      }}
    >
      <span data-testid="route-title" style={SINGLE_LINE_TITLE}>
        {title}
      </span>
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
  title,
  position,
  under,
}: {
  readonly track: TrackPosition[];
  readonly title: string;
  readonly position?: WorldPosition;
  readonly under: number;
}) {
  const shown = useMemo(() => thin(measureTrack(track), MAX_POINTS), [track]);
  const project = useMemo(() => fitPlaces(shown, MAP.width, MAP.height, MAP.pad), [shown]);
  const points = useMemo(() => shown.map(project), [shown, project]);
  const here = position ? indexAtDistance(shown, position.distance) : undefined;
  const rider = position ? project(position) : undefined;

  return (
    <div
      data-testid="route-map"
      data-map="track"
      data-under={under}
      style={{
        position: 'relative',
        height: MAP_VIEW + under,
        overflow: 'hidden',
        background: `radial-gradient(95% 85% at 50% ${MAP_VIEW}px, rgb(30 52 88 / .34), transparent)`,
      }}
    >
      <div
        data-tilt=""
        style={{ transform: TILT, transformOrigin: `50% ${MAP.height}px`, marginTop: MAP_VIEW - MAP.height }}
      >
        <svg
          viewBox={`0 0 ${MAP.width} ${MAP.height + under}`}
          width="100%"
          height={MAP.height + under}
          aria-hidden="true"
          style={{ display: 'block' }}
        >
          {GRID_X.map((x) => (
            <line key={`x${x}`} x1={x} y1={0} x2={x} y2={MAP.height + under} stroke="rgb(255 255 255 / .06)" />
          ))}
          {gridY(under).map((y) => (
            <line key={`y${y}`} x1={0} y1={y} x2={MAP.width} y2={y} stroke="rgb(255 255 255 / .06)" />
          ))}
          <polyline
            data-testid="route-track"
            points={polyline(points)}
            fill="none"
            stroke="rgb(255 255 255 / .56)"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {here !== undefined && here > 0 ? (
            <polyline
              data-testid="route-ridden"
              points={polyline(points.slice(0, here + 1))}
              fill="none"
              stroke="var(--ridrs-accent)"
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {rider ? (
            <g data-testid="route-rider">
              <circle cx={rider.x} cy={rider.y} r={8.5} fill="rgb(204 255 0 / .24)" />
              <circle cx={rider.x} cy={rider.y} r={4.8} fill="var(--ridrs-accent)" stroke="#080d16" strokeWidth={2} />
            </g>
          ) : null}
        </svg>
      </div>
      <MapProfileScrim under={under} />
      <MapTitleScrim title={title} />
    </div>
  );
}

/** The live map's height in the box above the profile: full-bleed to the outer edges. */
const LIVE_HEIGHT = 196;

/**
 * The map of the route: a real map leaning back where the page can draw one (ADR 0097), else the
 * track alone, bleeding flush to the top, left and right edges of `route-box`. It goes on `under`
 * px further down, as the background of the elevation profile laid over it.
 */
function RouteMap({
  track,
  title,
  position,
  under,
}: {
  readonly track: TrackPosition[];
  readonly title: string;
  readonly position?: WorldPosition;
  readonly under: number;
}) {
  const [failed, setFailed] = useState(false);
  const live = useMemo(() => canDrawMap(), []);
  if (!live || failed) {
    return <TrackMap track={track} title={title} under={under} {...(position ? { position } : {})} />;
  }
  return (
    <div
      data-testid="route-map"
      data-map="live"
      data-under={under}
      style={{
        position: 'relative',
        height: LIVE_HEIGHT + under,
        overflow: 'hidden',
      }}
    >
      <LiveMap
        track={track}
        {...(position ? { position } : {})}
        height={LIVE_HEIGHT + under}
        cover={under}
        onFail={() => setFailed(true)}
      />
      <MapProfileScrim under={under} />
      <MapTitleScrim title={title} />
      <span
        style={{
          position: 'absolute',
          // In the strip below the profile's drawing.
          left: 8,
          bottom: 3,
          fontSize: 8,
          lineHeight: 1.2,
          // Required by the data's licences, so it stays legible, but recedes behind the profile.
          color: 'rgb(255 255 255 / .4)',
          textShadow: '0 1px 2px rgb(0 0 0 / .5)',
        }}
      >
        {MAP_ATTRIBUTION}
      </span>
    </div>
  );
}

/** The distance left, large, and the route's length beside it: "0.9 / 1.2 km". */
function RemainingDistance({
  remaining,
  total,
  language,
}: {
  readonly remaining: number;
  readonly total: number;
  readonly language: Language;
}) {
  const km = (meters: number) => localizeNumber(formatDecimal(meters / 1000, 1), language);
  return (
    <>
      <span style={{ fontSize: REMAINING_SIZE, fontWeight: 600, letterSpacing: '-.01em', color: '#ffffff' }}>
        {km(Math.max(0, remaining))}
      </span>
      <span style={{ fontSize: TOTAL_SIZE, fontWeight: 500, color: 'rgb(241 245 249 / .78)' }}>
        {` / ${km(total)} km`}
      </span>
    </>
  );
}

/** Text sizes of the distance; the large remaining distance and the total beside it. */
const REMAINING_SIZE = 22;
const TOTAL_SIZE = 13;
/** How far the distance keeps from the profile's edges. */
const DISTANCE_INSET = { x: 12, y: 7 } as const;
/** Width of a character of the monospaced distance, as a share of its size. */
const MONO_ADVANCE = 0.62;

/**
 * The box the distance takes, sized for the route's total in both places: the remaining distance
 * never has more digits, so the corner does not change during the ride.
 */
function distanceBox(total: string) {
  return {
    width: Math.ceil(total.length * REMAINING_SIZE * MONO_ADVANCE + ` / ${total} km`.length * TOTAL_SIZE * MONO_ADVANCE),
    height: REMAINING_SIZE,
    inset: DISTANCE_INSET,
  };
}

const DISTANCE_TEXT = {
  fontFamily: 'var(--ridrs-font-mono)',
  lineHeight: 1,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  textShadow: '0 1px 4px rgb(8 13 22 / .95), 0 0 10px rgb(8 13 22 / .9)',
} as const;

/**
 * Full-bleed elevation profile laid over the foot of the map (`overMap`), with no line between
 * them: its grade-coloured terrain fades cleanly to transparent via an SVG mask, the rider dot
 * rides on the elevation curve with a line from the drawing's foot up to it, and the
 * remaining/total distance sits as flat text without a nested capsule, in the corner where it
 * collides least with the elevation. A strip below the drawing stays free for the map's
 * attribution. A click asks to teleport the ride to the distance along the track under the
 * pointer (ADR 0164).
 */
function RouteProfile({
  offer,
  distance,
  language,
  overMap,
  onTeleport,
}: {
  readonly offer: RouteOffer;
  readonly distance?: number;
  readonly language: Language;
  readonly overMap: boolean;
  /** m along the track the rider clicked; absent, the profile takes no clicks. */
  readonly onTeleport?: (trackDistance: number) => void;
}) {
  const id = useId().replace(/[^A-Za-z0-9-]/g, '');
  const fadeId = `route-fade-${id}`;
  const maskId = `route-mask-${id}`;
  const lineMaskId = `route-line-mask-${id}`;
  const { stretches, line } = useMemo(
    () => profileOf(offer.sparkline ?? [], offer.distance, PROFILE.width, PROFILE.height, DRAWN),
    [offer],
  );
  const at =
    distance === undefined || offer.distance <= 0 ? undefined : Math.min(Math.max(distance / offer.distance, 0), 1);
  const x = at === undefined ? undefined : at * PROFILE.width;
  const riderY = x === undefined ? undefined : (profileYAt(line, x) ?? 4);
  const corner = useMemo(
    () =>
      distanceCorner(
        line,
        PROFILE.width,
        PROFILE.height,
        distanceBox(localizeNumber(formatDecimal(offer.distance / 1000, 1), language)),
      ),
    [line, offer.distance, language],
  );

  return (
    <div
      data-testid="route-profile"
      {...(at === undefined ? {} : { 'data-at': String(at) })}
      {...(onTeleport && offer.distance > 0
        ? {
            onClick: (event: MouseEvent<HTMLDivElement>) => {
              const box = event.currentTarget.getBoundingClientRect();
              if (event.button !== 0 || box.width <= 0) return;
              const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
              onTeleport(share * offer.distance);
            },
          }
        : {})}
      style={{
        position: 'relative',
        height: PROFILE.height + PROFILE_FOOT,
        ...(overMap ? { marginTop: -(PROFILE.height + PROFILE_FOOT) } : {}),
        // The box lets the pointer through to the ride; the profile takes clicks to teleport.
        ...(onTeleport ? { pointerEvents: 'auto', cursor: 'pointer' } : {}),
      }}
    >
      <svg
        viewBox={`0 0 ${PROFILE.width} ${DRAWN}`}
        width="100%"
        height={DRAWN}
        aria-hidden="true"
        style={{ display: 'block' }}
      >
        <defs>
          {/* Below the elevation line: solid at it, easing to GROUND_LOW over GROUND_EASE. The mask reads
              brightness; each step is opaque and covers the one above it from its depth on. */}
          <mask
            id={lineMaskId}
            maskUnits="userSpaceOnUse"
            x={0}
            y={0}
            width={PROFILE.width}
            height={DRAWN}
            style={{ colorInterpolation: 'sRGB' }}
          >
            {GROUND_STEPS.map((depth) => {
              const level = Math.round(255 * (1 - ((1 - GROUND_LOW) * depth) / GROUND_EASE));
              return (
                <polygon
                  key={depth}
                  points={groundBelow(line, depth, DRAWN)}
                  fill={`rgb(${level} ${level} ${level})`}
                />
              );
            })}
          </mask>
          {/* At the foot, below the lowest the line can reach: one soft fade out, through the attribution strip. */}
          <linearGradient id={fadeId} gradientUnits="userSpaceOnUse" x1={0} y1={PROFILE.height} x2={0} y2={DRAWN}>
            <stop offset="0%" stopColor="#ffffff" stopOpacity={1} />
            <stop offset="40%" stopColor="#ffffff" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
          </linearGradient>
          <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={PROFILE.width} height={DRAWN}>
            <rect x={0} y={0} width={PROFILE.width} height={DRAWN} fill={`url(#${fadeId})`} />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <g mask={`url(#${lineMaskId})`}>
          {stretches.map((stretch) => (
            <polygon
              key={stretch.from}
              points={stretch.polygon}
              fill={stretch.colour}
              stroke={stretch.colour}
              strokeWidth={0.6}
            />
          ))}
          {/* The part ahead is shaded, not see-through; one group, so no seams show where stretches meet. */}
          <g opacity={0.28}>
            {stretches
              .filter((stretch) => at === undefined || stretch.to > at)
              .map((stretch) => (
                <polygon
                  key={stretch.from}
                  points={stretch.polygon}
                  fill="#080d16"
                  stroke="#080d16"
                  strokeWidth={0.6}
                />
              ))}
          </g>
          </g>
        </g>
        <polyline
          data-testid="route-profile-line"
          points={polyline(line)}
          fill="none"
          stroke="rgb(255 255 255 / .88)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
        {x === undefined || riderY === undefined ? null : (
          <g>
            <line
              data-testid="route-profile-rider-line"
              x1={x}
              y1={riderY}
              x2={x}
              y2={DRAWN}
              stroke="var(--ridrs-accent)"
              strokeWidth={1.4}
            />
            <circle
              data-testid="route-profile-rider"
              cx={x}
              cy={riderY}
              r={3.2}
              fill="var(--ridrs-accent)"
              stroke="#080d16"
              strokeWidth={1.5}
            />
          </g>
        )}
      </svg>
      {offer.distance > 0 ? (
        <span
          data-testid="route-distance"
          data-corner={corner}
          style={{
            ...DISTANCE_TEXT,
            position: 'absolute',
            ...(corner.endsWith('left') ? { left: DISTANCE_INSET.x } : { right: DISTANCE_INSET.x }),
            ...(corner.startsWith('top')
              ? { top: DISTANCE_INSET.y }
              : { bottom: PROFILE_FOOT + DISTANCE_INSET.y }),
          }}
        >
          <RemainingDistance remaining={offer.distance - (distance ?? 0)} total={offer.distance} language={language} />
        </span>
      ) : null}
    </div>
  );
}

/**
 * The route navigator at the top right, a flat full-bleed frosted sheet (`padding: 0`): the map
 * bleeds to the top and side edges and goes on down to the bottom edge, and the elevation profile
 * lies over its foot, with no line between them. Hidden on a free ride without a route.
 */
export function RouteBoxView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const offer = useRideRoute(ctx);
  const track = useTrack(offer);
  const [state, setState] = useState<PhysicsState>();
  const [position, setPosition] = useState<WorldPosition>();
  useEffect(() => ctx.events.subscribe(physicsStateEvent, ({ payload }) => setState(payload)), [ctx]);
  useEffect(() => ctx.events.subscribe(worldPositionEvent, ({ payload }) => setPosition(payload)), [ctx]);

  const measured = useMemo(() => (track ? measureTrack(track) : undefined), [track]);
  const offset = useTrackOffset(measured, position, useRideEntry(ctx));
  // The maps and the profile measure along the track, cuts of the video included.
  const placed = useMemo(
    () => (position ? { ...position, distance: position.distance + offset } : undefined),
    [position, offset],
  );

  if (!offer) return null;

  const hasProfile = (offer.sparkline?.length ?? 0) > 1;
  const trackDistance = state ? state.distance + offset : undefined;

  return (
    <section
      data-testid="route-box"
      aria-label={offer.title ?? text.gradient}
      style={{
        ...HUD_PANEL_GLASS,
        position: 'absolute',
        // Below the window's title bar; at the top edge in fullscreen.
        top: 'var(--ridrs-hud-inset-top)',
        right: 16,
        width: WIDTH,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        padding: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {track ? (
        <RouteMap
          track={track}
          title={offer.title}
          under={hasProfile ? PROFILE.height + PROFILE_FOOT : 0}
          {...(placed ? { position: placed } : {})}
        />
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '9px 12px' }}>
          <span data-testid="route-title" style={SINGLE_LINE_TITLE}>
            {offer.title}
          </span>
        </div>
      )}
      {hasProfile ? (
        <RouteProfile
          offer={offer}
          language={language}
          overMap={Boolean(track)}
          // The profile runs along the track; the physics counts the odometer, which skips a cut.
          onTeleport={(trackDistance) =>
            ctx.events.publish(activityTeleportRequestedEvent, { distance: Math.max(0, trackDistance - offset) })
          }
          {...(trackDistance !== undefined ? { distance: trackDistance } : {})}
        />
      ) : offer.distance > 0 ? (
        <span data-testid="route-distance" style={{ ...DISTANCE_TEXT, alignSelf: 'flex-end', padding: '2px 12px 10px' }}>
          <RemainingDistance remaining={offer.distance - (trackDistance ?? 0)} total={offer.distance} language={language} />
        </span>
      ) : null}
    </section>
  );
}
