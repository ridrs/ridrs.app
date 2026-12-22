// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HudSettings, Language, RouteOffer } from '@ridrs/contracts';
import { formatDecimal, localizeNumber } from '@ridrs/ui-sdk';
import { type MouseEvent, memo, useId, useMemo } from 'react';
import { distanceCorner, polyline, profileOf, profileYAt } from './route.ts';
import { WIDTH } from './route-layout.ts';

const PROFILE = { width: WIDTH, height: 76 } as const;
/**
 * The strip below the elevation drawing: the map's attribution reads in it, under the profile
 * rather than over it, with a little space above.
 */
const PROFILE_FOOT = 18;
export const DRAWN = PROFILE.height + PROFILE_FOOT;
type DistanceMode = HudSettings['routeDistance'];
export type RouteSummary = Pick<RouteOffer, 'title' | 'distance' | 'sparkline'>;

export function RouteDistance({
  mode,
  distance,
  total,
  language,
}: {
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
      <span
        style={{
          fontSize: REMAINING_SIZE,
          fontWeight: 600,
          letterSpacing: '-.01em',
          color: '#ffffff',
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          aria-hidden="true"
          style={{ marginRight: 5, verticalAlign: 'baseline', color: 'var(--ridrs-accent)' }}
        >
          <path
            d="M2 15V2m0 0c4-3 7 3 12 0v7c-5 3-8-3-12 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
        {value < 100 ? `${Math.ceil(value)} m` : pair ? km(value) : `${km(value)} km`}
      </span>
      {pair && (
        <span style={{ fontSize: TOTAL_SIZE, fontWeight: 500, color: 'rgb(241 245 249 / .78)' }}>
          {` / ${km(total)} km`}
        </span>
      )}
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
    width: Math.ceil(
      21 +
        Math.max(total.length, 4) * REMAINING_SIZE * MONO_ADVANCE +
        ` / ${total} km`.length * TOTAL_SIZE * MONO_ADVANCE,
    ),
    height: REMAINING_SIZE,
    inset: DISTANCE_INSET,
  };
}

export const DISTANCE_TEXT = {
  fontFamily: 'var(--ridrs-font-mono)',
  lineHeight: 1,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  textShadow: '0 1px 4px rgb(8 13 22 / .95), 0 0 10px rgb(8 13 22 / .9)',
} as const;

/** One fill for the whole slope, avoiding seams between adjacent grade bands. */
const GradeBands = memo(function GradeBands({
  id,
  profile,
}: {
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
export function RouteProfile({
  mode,
  offer,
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
    distance === undefined || offer.distance <= 0
      ? undefined
      : Math.min(Math.max(distance / offer.distance, 0), 1);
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
          <linearGradient
            id={pinId}
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1={PROFILE.height}
            x2="0"
            y2={DRAWN}
          >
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
        <polyline
          data-testid="route-profile-line"
          points={outline}
          fill="none"
          stroke="rgb(241 245 249 / .96)"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <polyline
          points={outline}
          fill="none"
          stroke="var(--ridrs-accent)"
          strokeWidth={2}
          strokeLinejoin="round"
          clipPath={`url(#${clipId})`}
        />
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
          <RouteDistance
            mode={mode}
            distance={distance ?? 0}
            total={offer.distance}
            language={language}
          />
        </span>
      ) : null}
    </div>
  );
}
