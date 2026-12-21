// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  activityTeleportRequestedEvent,
  activityWorldRequestedEvent,
  DEFAULT_HUD, HUD_KEY, type HudSettings, hudSettingsState,
  type Language,
  physicsStateEvent,
  type RideWorld,
  type RouteOffer,
  type WorldPosition,
  worldPositionEvent,
} from '@ridrs/contracts';
import { createPhysicsPresentation } from '@ridrs/presentation';
import type { TrackPosition } from '@ridrs/ride';
import { canDrawMap, MAP_ATTRIBUTION } from '@ridrs/ui-preview';
import { formatDecimal, localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { memo, type MouseEvent, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { HUD_PANEL_GLASS } from './hud-style.ts';
import { messages } from './i18n/index.ts';
import { BigLiveMap, LiveMap } from './live-map.tsx';
import { isMapKey } from './map-key.ts';
import {
  type OtherVideoTrack,
  useHasReadyVideos,
  useOtherVideoTracks,
  useRideEntry,
  useRideRoute,
  useTrack,
  useTrackOffset,
} from './ride-route.ts';
import {
  distanceCorner,
  fitPlaces,
  indexAtDistance,
  type MeasuredPlace,
  measureTrack,
  type PickedMapTarget,
  pickMapTarget,
  polyline,
  profileOf,
  profileYAt,
  riderAt,
  thin,
} from './route.ts';

const WIDTH = 344;
const MAP = { width: WIDTH, height: 252, pad: 18 } as const;
/** What shows of the map once it leans back: the plane's foot stays, its top recedes. */
const MAP_VIEW = 178;
const PROFILE = { width: WIDTH, height: 76 } as const;
/**
 * The strip below the elevation drawing: the map's attribution reads in it, under the profile
 * rather than over it, with a little space above.
 */
const PROFILE_FOOT = 18;
const DRAWN = PROFILE.height + PROFILE_FOOT;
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
  fontSize: 'var(--ridrs-size-body)',
  fontWeight: 600,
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
  'linear-gradient(180deg, rgb(8 13 22 / .85) 0%, rgb(8 13 22 / .65) 22%, rgb(8 13 22 / .3) 46%, rgb(8 13 22 / .15) 68%, rgb(8 13 22 / .05) 86%, transparent 100%)';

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
        <span data-testid="route-title" style={SINGLE_LINE_TITLE}>{title}</span>
      </div>
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16"
        style={{ position: 'absolute', right: 14, top: 14, opacity: 0.8 }}>
        <path d="M2 6V2H6 M10 2H14V6 M14 10V14H10 M6 14H2V10"
          fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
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
  const ridden = useMemo(() => here === undefined ? '' : polyline(points.slice(0, here + 1)), [points, here]);
  const tip = here === undefined ? undefined : points[here];
  // Stay exactly on the drawn line, even when the overview omits intermediate vertices.
  const at = position ? riderAt(shown, position.distance) : undefined;
  const rider = at ? project(at) : undefined;

  return (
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
          <line data-testid="route-ridden-tip" x1={tip.x} y1={tip.y} x2={rider.x} y2={rider.y}
            stroke="var(--ridrs-accent)" strokeWidth={3.5} strokeLinecap="round" />
        ) : null}
        {rider ? (
          <g data-testid="route-rider" style={{ transformBox: 'fill-box', transformOrigin: 'center', transform: 'scaleY(1.6)' }}>
            <circle cx={rider.x} cy={rider.y} r={12} fill="rgb(204 255 0 / .24)" />
            <circle cx={rider.x} cy={rider.y} r={6} fill="var(--ridrs-accent)" stroke="#080d16" strokeWidth={2} />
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
function RouteMap({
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

type DistanceMode = HudSettings['routeDistance'];
type RouteSummary = Pick<RouteOffer, 'title' | 'distance' | 'sparkline'>;

function RouteDistance({ mode, distance, total, language }: {
  readonly mode: DistanceMode;
  readonly distance: number;
  readonly total: number;
  readonly language: Language;
}) {
  const km = (meters: number) => localizeNumber(formatDecimal(meters / 1000, 1), language);
  const ridden = Math.min(total, Math.max(0, distance));
  const value = mode === 'total' ? total : mode.startsWith('ridden') ? ridden : total - ridden;
  const pair = mode.endsWith('-total');
  return (
    <>
      <span style={{ fontSize: REMAINING_SIZE, fontWeight: 600, letterSpacing: '-.01em', color: '#ffffff' }}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
          style={{ marginRight: 5, verticalAlign: 'baseline', color: 'var(--ridrs-accent)' }}>
          <path d="M2 15V2m0 0c4-3 7 3 12 0v7c-5 3-8-3-12 0" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        {value < 100 ? `${Math.ceil(value)} m` : pair ? km(value) : `${km(value)} km`}
      </span>
      {pair && <span style={{ fontSize: TOTAL_SIZE, fontWeight: 500, color: 'rgb(241 245 249 / .78)' }}>
        {` / ${km(total)} km`}
      </span>}
    </>
  );
}

/** Text sizes of the distance; the large remaining distance and the total beside it. */
const REMAINING_SIZE = 24;
const TOTAL_SIZE = 13;
/** How far the distance keeps from the profile's edges. */
const DISTANCE_INSET = { x: 14, y: 6 } as const;
/** Width of a character of the monospaced distance, as a share of its size. */
const MONO_ADVANCE = 0.62;

/**
 * The box the distance takes, sized for the route's total in both places: the remaining distance
 * never has more digits, so the corner does not change during the ride.
 */
function distanceBox(total: string) {
  return {
    width: Math.ceil(21 + Math.max(total.length, 4) * REMAINING_SIZE * MONO_ADVANCE + ` / ${total} km`.length * TOTAL_SIZE * MONO_ADVANCE),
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

/** One fill for the whole slope, avoiding seams between adjacent grade bands. */
const GradeBands = memo(function GradeBands({ id, profile }: {
  readonly id: string;
  readonly profile: ReturnType<typeof profileOf>;
}) {
  return (
    <linearGradient id={id}>
      {profile.stretches.map(({ from, to, colour }) => (
        <stop key={from} offset={(from + to) / 2} stopColor={colour} />
      ))}
    </linearGradient>
  );
});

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
  mode, offer,
  distance,
  language,
  overMap,
  onTeleport,
}: {
  readonly mode: DistanceMode;
  readonly offer: RouteSummary;
  readonly distance?: number;
  readonly language: Language;
  readonly overMap: boolean;
  /** m along the track the rider clicked; absent, the profile takes no clicks. */
  readonly onTeleport?: (trackDistance: number) => void;
}) {
  const id = useId().replace(/[^A-Za-z0-9-]/g, '');
  const fadeId = `route-fade-${id}`;
  const maskId = `route-mask-${id}`;
  const bandsId = `route-bands-${id}`;
  const pinId = `route-pin-${id}`;
  const clipId = `route-progress-${id}`;
  const profile = useMemo(
    () => profileOf(offer.sparkline ?? [], offer.distance, PROFILE.width, PROFILE.height),
    [offer],
  );
  const { line } = profile;
  const outline = useMemo(() => polyline(line), [line]);
  const ground = useMemo(() => `${outline} ${WIDTH},${DRAWN} 0,${DRAWN}`, [outline]);
  const at =
    distance === undefined || offer.distance <= 0 ? undefined : Math.min(Math.max(distance / offer.distance, 0), 1);
  const x = at === undefined ? undefined : at * PROFILE.width;
  const riderY = x === undefined ? undefined : (profileYAt(line, x) ?? 4);
  // Keep the label still through the ride. Where even the best corner contains terrain,
  // lift it into the scrim above the skyline so neither the pin nor a summit can cross it.
  const { corner, labelTop } = useMemo(() => {
    const box = distanceBox(localizeNumber(formatDecimal(offer.distance / 1000, 1), language));
    const corner = distanceCorner(line, WIDTH, PROFILE.height, box);
    const left = corner.endsWith('left') ? box.inset.x : WIDTH - box.inset.x - box.width;
    const right = left + box.width;
    let peak = Math.min(profileYAt(line, left) ?? DRAWN, profileYAt(line, right) ?? DRAWN);
    for (const point of line) {
      if (point.x > left && point.x < right) peak = Math.min(peak, point.y);
    }
    const labelTop = Math.min(box.inset.y, Math.floor(peak) - box.height - 8);
    return { corner, labelTop };
  }, [line, offer.distance, language]);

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
        marginTop: overMap ? -DRAWN : Math.max(0, -labelTop),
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
          <GradeBands id={bandsId} profile={profile} />
          <linearGradient id={pinId} gradientUnits="userSpaceOnUse" x1="0" y1={PROFILE.height} x2="0" y2={DRAWN}>
            <stop offset="0%" stopColor="var(--ridrs-accent)" />
            <stop offset="60%" stopColor="var(--ridrs-accent)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="white" stopOpacity=".85" />
            <stop offset="80%" stopColor="white" stopOpacity=".46" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id={maskId}>
            <rect width={WIDTH} height={DRAWN} fill={`url(#${fadeId})`} />
          </mask>
          <clipPath id={clipId}>
            <rect data-testid="route-profile-progress" width={x ?? 0} height={DRAWN} />
          </clipPath>
        </defs>
        <g mask={`url(#${maskId})`}>
          <polygon points={ground} fill={`url(#${bandsId})`} />
          <polygon points={ground} clipPath={`url(#${clipId})`} fill="rgb(8 13 22 / .55)" />
        </g>
        <polyline data-testid="route-profile-line" points={outline} fill="none"
          stroke="rgb(241 245 249 / .96)" strokeWidth={1.8} strokeLinejoin="round" />
        <polyline points={outline} fill="none" stroke="var(--ridrs-accent)" strokeWidth={2}
          strokeLinejoin="round" clipPath={`url(#${clipId})`} />
        {x === undefined || riderY === undefined ? null : (
          <g>
            <line
              data-testid="route-profile-rider-line"
              x1={x}
              y1={riderY}
              x2={x}
              y2={DRAWN}
              stroke={`url(#${pinId})`}
              strokeWidth={1.6}
            />
            <circle
              data-testid="route-profile-rider"
              cx={x}
              cy={riderY}
              r={4.5}
              fill="var(--ridrs-accent)"
              stroke="#080d16"
              strokeWidth={2}
            />
          </g>
        )}
      </svg>
      {mode !== 'hidden' && offer.distance > 0 ? (
        <span
          data-testid="route-distance"
          data-corner={corner}
          style={{
            ...DISTANCE_TEXT,
            position: 'absolute',
            ...(corner.endsWith('left') ? { left: DISTANCE_INSET.x } : { right: DISTANCE_INSET.x }),
            top: labelTop,
            pointerEvents: 'none',
          }}
        >
          <RouteDistance mode={mode} distance={distance ?? 0} total={offer.distance} language={language} />
        </span>
      ) : null}
    </div>
  );
}

const BIG_MAP = { width: 800, height: 500, pad: 36 } as const;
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
  const basis = useMemo(
    () => (shown.length > 0 ? shown : others.flatMap((video) => video.places)),
    [shown, others],
  );
  const project = useMemo(
    () => fitPlaces(basis, BIG_MAP.width, BIG_MAP.height, BIG_MAP.pad),
    [basis],
  );
  const points = useMemo(() => shown.map(project), [shown, project]);
  const otherLines = useMemo(
    () => others.map((video) => ({ id: video.id, points: polyline(video.places.map(project)) })),
    [others, project],
  );
  const here = position && shown.length > 0 ? indexAtDistance(shown, position.distance) : undefined;
  const rider = position && basis.length > 0 ? project(position) : undefined;

  const pickFrom = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0 || basis.length === 0) return undefined;
    const scale = Math.min(box.width / BIG_MAP.width, box.height / BIG_MAP.height);
    const padX = (box.width - BIG_MAP.width * scale) / 2;
    const padY = (box.height - BIG_MAP.height * scale) / 2;
    return pickMapTarget(
      { x: event.clientX - box.left, y: event.clientY - box.top },
      (place) => {
        const p = project(place);
        return { x: padX + p.x * scale, y: padY + p.y * scale };
      },
      measured,
      others,
    );
  };

  return (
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
          <line key={`bx${x}`} x1={x} y1={0} x2={x} y2={BIG_MAP.height} stroke="rgb(255 255 255 / .05)" />
        ))}
        {BIG_GRID_Y.map((y) => (
          <line key={`by${y}`} x1={0} y1={y} x2={BIG_MAP.width} y2={y} stroke="rgb(255 255 255 / .05)" />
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
            <circle cx={rider.x} cy={rider.y} r={5} fill="var(--ridrs-accent)" stroke="rgb(8 13 22)" strokeWidth={2} />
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
const BigRouteMap = memo(function BigRouteMap({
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
        <div data-testid="route-big-map-canvas" data-map="live" style={{ position: 'absolute', inset: 0 }}>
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

/**
 * The route navigator at the top right, a flat full-bleed frosted sheet (`padding: 0`): the map
 * bleeds to the top and side edges and goes on down to the bottom edge, and the elevation profile
 * lies over its foot, with no line between them. Hidden on a free ride without a route; M or a
 * click on the mini-map opens the big overview map (ADR 0179).
 */
export function RouteBoxView({
  ctx,
  container,
}: {
  readonly ctx: UiContext;
  readonly container?: HTMLElement;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const offer = useRideRoute(ctx);
  const entry = useRideEntry(ctx);
  const track = useTrack(offer);
  const hasVideos = useHasReadyVideos(ctx);
  const [maximized, setMaximized] = useState(false);
  const closeMap = useCallback(() => setMaximized(false), []);
  const [position, setPosition] = useState<WorldPosition>();
  const [distance, setDistance] = useState<number>();
  useEffect(() => {
    const presentation = createPhysicsPresentation(ctx.events);
    let session: string | undefined;
    let route: string | undefined;
    let presented: number | undefined;
    const stopActivity = ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      const ended = payload.state === 'idle' || payload.state === 'finished';
      const next = ended ? undefined : payload.sessionId;
      const nextRoute = ended ? undefined : payload.world?.route;
      if (next !== session || route !== nextRoute) {
        setPosition(undefined);
        setDistance(undefined);
        presented = undefined;
      }
      if (ended) setMaximized(false);
      session = next;
      route = nextRoute;
    });
    const stopPosition = ctx.events.subscribe(worldPositionEvent, ({ payload }) => setPosition(payload));
    // A standalone state still supplies the profile when no batches are available.
    const stopState = ctx.events.subscribe(physicsStateEvent, ({ payload }) => {
      if (presented === undefined) setDistance(payload.distance);
    });
    const stopFrames = ctx.frames.onFrame(({ time }) => {
      if (!session || !route) return;
      const shown = presentation.at(time);
      if (shown.status !== 'available' || shown.sessionId !== session || shown.distance === presented) return;
      presented = shown.distance;
      setDistance(presented);
    });
    return () => {
      stopFrames();
      stopState();
      stopPosition();
      stopActivity();
      presentation.dispose();
    };
  }, [ctx]);

  const canOpenMap = offer !== undefined || hasVideos;
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isMapKey(event) || container?.closest('[inert]')) return;
      if (!canOpenMap && !maximized) return;
      event.preventDefault();
      setMaximized((was) => !was);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [container, canOpenMap, maximized]);

  useEffect(() => {
    if (!maximized) return undefined;
    return ctx.onBack(closeMap);
  }, [ctx, maximized, closeMap]);

  const measured = useMemo(() => (track ? measureTrack(track) : undefined), [track]);
  const offset = useTrackOffset(measured, position, entry);
  // The maps and the profile measure along the track, cuts of the video included.
  const placed = useMemo(
    () => (position ? { ...position, distance: position.distance + offset } : undefined),
    [position, offset],
  );
  const others = useOtherVideoTracks(ctx, offer?.id, maximized);

  const onPickMapTarget = useCallback(
    (picked: PickedMapTarget<RideWorld>) => {
      if (picked.kind === 'other') {
        ctx.events.publish(activityWorldRequestedEvent, {
          world: { ...picked.world, entry: picked.distance },
        });
        return;
      }
      if (offer && entry > 0 && picked.distance < offset) {
        ctx.events.publish(activityWorldRequestedEvent, {
          world: { ...offer.world, entry: picked.distance },
        });
        return;
      }
      ctx.events.publish(activityTeleportRequestedEvent, {
        distance: Math.max(0, picked.distance - offset),
      });
    },
    [ctx, offer, entry, offset],
  );

  const trackDistance = distance === undefined ? placed?.distance : distance + offset;
  const rider = useMemo(
    () => measured && trackDistance !== undefined ? riderAt(measured, trackDistance) : undefined,
    [measured, trackDistance],
  );

  if (maximized) {
    return (
      <BigRouteMap
        title={offer?.title ?? text.otherVideos}
        others={others}
        language={language}
        closeLabel={text.closeMap}
        otherVideosLabel={text.otherVideos}
        onPick={onPickMapTarget}
        onClose={closeMap}
        {...(track ? { track } : {})}
        {...(measured ? { measured } : {})}
        {...(placed ? { position: placed } : {})}
      />
    );
  }

  if (!offer) return null;

  return <RoutePanel ctx={ctx} offer={offer} distance={trackDistance} measured={measured} rider={rider}
    onExpand={() => setMaximized(true)}
    onTeleport={(at) => ctx.events.publish(activityTeleportRequestedEvent, { distance: Math.max(0, at - offset) })} />;
}

function RoutePanel({ ctx, offer, distance, measured, rider, onExpand, onTeleport }: {
  readonly ctx: UiContext;
  readonly offer: RouteSummary;
  readonly distance: number | undefined;
  readonly measured: readonly MeasuredPlace[] | undefined;
  readonly rider: MeasuredPlace | undefined;
  readonly onExpand?: () => void;
  readonly onTeleport?: (at: number) => void;
}) {
  const language = useLanguage(ctx);
  const text = useMessages(ctx, messages);
  const mode = (useStateEntries(ctx, hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD).routeDistance;
  const hasProfile = (offer.sparkline?.length ?? 0) > 1;

  return (
    <section
      data-testid="route-box"
      data-hud-part="route"
      aria-label={offer.title ?? text.gradient}
      style={{
        ...HUD_PANEL_GLASS,
        position: 'absolute',
        // Below the window's title bar; at the top edge in fullscreen.
        top: 'var(--ridrs-hud-inset-top)',
        right: 16,
        width: WIDTH,
        transformOrigin: 'top right',
        transform: 'var(--ridrs-hud-route-scale, none)',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        padding: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {measured ? (
        <RouteMap
          track={measured}
          title={offer.title}
          expandLabel={text.expandMap}
          under={hasProfile ? DRAWN : 0}
          onExpand={onExpand}
          {...(rider ? { position: rider } : {})}
        />
      ) : (
        <div
          onClick={onExpand}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            padding: '9px 12px',
            pointerEvents: 'auto',
            cursor: 'pointer',
          }}
        >
          <span data-testid="route-title" style={SINGLE_LINE_TITLE}>
            {offer.title}
          </span>
        </div>
      )}
      {hasProfile ? (
        <RouteProfile
          offer={offer}
          language={language}
          mode={mode}
          overMap={Boolean(measured)}
          {...(onTeleport ? { onTeleport } : {})}
          {...(distance !== undefined ? { distance } : {})}
        />
      ) : mode !== 'hidden' && offer.distance > 0 ? (
        <span data-testid="route-distance" style={{ ...DISTANCE_TEXT, alignSelf: 'flex-end', padding: '2px 12px 10px' }}>
          <RouteDistance mode={mode} distance={distance ?? 0} total={offer.distance} language={language} />
        </span>
      ) : null}
    </section>
  );
}

// Synthetic track for the offline map. Both the rider and the profile sit at kilometre twelve.
const previewTrack = ([
  [0, 0], [1, 1], [1, 2], [2, 3], [3, 2], [4, 3], [3, 4], [4, 5], [6, 6],
  [5, 7], [6, 8], [5, 9], [4, 8], [3, 9], [4, 10], [4, 11],
] as const).map(([y, x], i) => ({ latitude: 46 + y / 100, longitude: 7 + x / 100, distance: i * 2000 }));

export function RoutePreview({ ctx }: { readonly ctx: UiContext }) {
  const offer = {
    title: 'Col de la Croix', distance: 30000,
    sparkline: [310, 320, 355, 410, 392, 410, 532, 611, 723, 706, 790, 890, 852, 680, 620, 560],
  };
  return <RoutePanel ctx={ctx} offer={offer} distance={12000} measured={previewTrack} rider={previewTrack[6]} />;
}
