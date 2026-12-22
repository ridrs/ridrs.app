// SPDX-License-Identifier: AGPL-3.0-or-later

/** A place on the earth in WGS 84 degrees. */
export interface Place {
  readonly latitude: number;
  readonly longitude: number;
}

/** A place on a track together with its cumulative distance (m) from the start. */
export interface MeasuredPlace extends Place {
  readonly distance: number;
}

/** A point in a drawing, in its own units, y downwards. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

const METRES_PER_DEGREE = (Math.PI / 180) * 6_371_000;

/** At most `max` of `items`, evenly picked, the first and the last always among them. */
export function thin<T>(items: readonly T[], max: number): T[] {
  if (items.length <= max) return [...items];
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => items[Math.round(i * step)] as T);
}

/**
 * Each place of `track` paired with its cumulative distance (m) from the start along the full
 * track. Measure before thinning so shortcuts across hairpins do not shrink distances.
 */
export function measureTrack<T extends Place>(
  track: readonly T[],
): (T & { readonly distance: number })[] {
  let distance = 0;
  return track.map((point, index) => {
    if (index > 0) distance += metresBetween(track[index - 1] as Place, point);
    return { ...point, distance };
  });
}

/**
 * The index of the last place of `track` at or before `distance` (m): where the rider is along
 * the route. Locating by distance rather than coordinates stays on the right leg of an
 * out-and-back, self-crossing or switchback track.
 */
export function indexAtDistance(
  track: readonly { readonly distance: number }[],
  distance: number,
): number {
  if (track.length <= 1) return 0;
  let low = 0;
  let high = track.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((track[middle]?.distance ?? 0) <= distance) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

/** m either side of the place the odometer expects within which the rider is looked for first. */
const NEAR = 50;
/** m a position may lie off the track near the expected place: GPS points the world dropped. */
const ON_TRACK = 25;
/**
 * m a position may lie off the track beyond the expected place: across a cut of the video the
 * world puts the rider on a point of the track itself, a long way further on.
 */
const ON_TRACK_AHEAD = 10;

/**
 * Where on the measured `track` the world puts the rider at `place`, in m along it: on the
 * nearest stretch within `NEAR` m of `expected` if it lies within `ON_TRACK` m, else on the first
 * stretch further on within `ON_TRACK_AHEAD` m; none if neither. Looking near the expected place
 * first keeps to the right leg of an out-and-back track; looking further on finds the rider past a
 * cut of the video, which the odometer does not count but the track does.
 */
export function locateOnTrack(
  track: readonly MeasuredPlace[],
  place: Place,
  expected: number,
): number | undefined {
  const east = Math.cos((place.latitude * Math.PI) / 180) * METRES_PER_DEGREE;
  const toMetres = (p: Place): Point => ({
    x: (p.longitude - place.longitude) * east,
    y: (p.latitude - place.latitude) * METRES_PER_DEGREE,
  });
  /** How far `place` lies off the stretch from point `i` to the next, and where along the track. */
  const onStretch = (i: number) => {
    const a = track[i] as MeasuredPlace;
    const b = track[i + 1] as MeasuredPlace;
    const pa = toMetres(a);
    const pb = toMetres(b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const squared = dx * dx + dy * dy;
    const t = squared > 0 ? Math.min(1, Math.max(0, -(pa.x * dx + pa.y * dy) / squared)) : 0;
    return {
      off: Math.hypot(pa.x + t * dx, pa.y + t * dy),
      along: t >= 1 ? b.distance : a.distance + t * (b.distance - a.distance),
    };
  };
  let near: { off: number; along: number } | undefined;
  let ahead = -1;
  for (let i = indexAtDistance(track, expected - NEAR); i < track.length - 1; i += 1) {
    const from = (track[i] as MeasuredPlace).distance;
    const to = (track[i + 1] as MeasuredPlace).distance;
    if (to < expected - NEAR) continue;
    if (from > expected + NEAR) {
      ahead = i;
      break;
    }
    const found = onStretch(i);
    if (
      !near ||
      found.off < near.off - 1e-6 ||
      (Math.abs(found.off - near.off) <= 1e-6 &&
        Math.abs(found.along - expected) < Math.abs(near.along - expected))
    ) {
      near = found;
    }
  }
  if (near && near.off <= ON_TRACK) return near.along;
  if (ahead < 0) return undefined;
  for (let i = ahead; i < track.length - 1; i += 1) {
    let found = onStretch(i);
    if (found.off > ON_TRACK_AHEAD) continue;
    // The nearest of the stretches in a row that lie this close.
    for (let j = i + 1; j < track.length - 1; j += 1) {
      const next = onStretch(j);
      if (next.off > ON_TRACK_AHEAD) break;
      if (next.off < found.off) found = next;
    }
    return found.along;
  }
  return undefined;
}

/** The rider on the original GPX, including the fraction of the current segment already ridden. */
export function riderAt(
  track: readonly MeasuredPlace[],
  distance: number,
): MeasuredPlace | undefined {
  const index = indexAtDistance(track, distance);
  const a = track[index];
  const b = track[index + 1];
  if (!a || !b || distance <= a.distance) return a;
  const fraction = (distance - a.distance) / (b.distance - a.distance);
  return {
    distance,
    latitude: a.latitude + fraction * (b.latitude - a.latitude),
    longitude: a.longitude + fraction * (b.longitude - a.longitude),
  };
}

/**
 * Spread each change of direction across the 20 m either side of the bend. Integrating signed
 * turns keeps north crossings short and a U-turn continuous even where its two legs coincide.
 * The weight and its derivative match at the window edges, independent of speed and frame rate.
 */
export function cameraBearing(track: readonly MeasuredPlace[], distance: number): number {
  const radius = 20;
  const start = indexAtDistance(track, Math.max(0, distance - radius));
  let previous = headingAt(track, start, 1);
  let bearing = previous;
  for (let i = start + 1; i < track.length - 1; i += 1) {
    const point = track[i] as MeasuredPlace;
    if (point.distance >= distance + radius) break;
    if (point.distance === track[i + 1]?.distance) continue;
    const next = headingAt(track, i, 1);
    const turn = ((next - previous + 540) % 360) - 180;
    const t = (distance + radius - point.distance) / (2 * radius);
    bearing += turn * t * t * (3 - 2 * t);
    previous = next;
  }
  return ((bearing % 360) + 360) % 360;
}

/**
 * m the measured `track` runs ahead of the odometer at the world's latest `position`: what cuts of
 * the video skipped, and what GPS points the world dropped took off. `previous` holds where the
 * position cannot be found on the track.
 */
export function trackOffset(
  track: readonly MeasuredPlace[],
  position: MeasuredPlace,
  previous: number,
): number {
  const along = locateOnTrack(track, position, position.distance + previous);
  return along === undefined ? previous : along - position.distance;
}

/**
 * A projection of places into a `width` × `height` drawing that shows them all, north up, with
 * `pad` around them and the same scale in both directions. Places are metres east and north of
 * the first one (equirectangular around its latitude): exact enough for a route's few kilometres.
 */
export function fitPlaces(
  places: readonly Place[],
  width: number,
  height: number,
  pad: number,
): (place: Place) => Point {
  const origin = places[0] ?? { latitude: 0, longitude: 0 };
  const east = Math.cos((origin.latitude * Math.PI) / 180) * METRES_PER_DEGREE;
  const toMetres = (place: Place): Point => ({
    x: (place.longitude - origin.longitude) * east,
    y: (place.latitude - origin.latitude) * METRES_PER_DEGREE,
  });
  const points = places.map(toMetres);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min(
    (width - 2 * pad) / Math.max(maxX - minX, 1),
    (height - 2 * pad) / Math.max(maxY - minY, 1),
  );
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  return (place) => {
    const { x, y } = toMetres(place);
    return { x: offsetX + (x - minX) * scale, y: height - (offsetY + (y - minY) * scale) };
  };
}

/** Points as the `points` of an SVG polyline. */
export const polyline = (points: readonly Point[]): string =>
  points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/**
 * The gradient bands of the route profile (`ui-route-profile/client/profile-data.ts`), from the
 * flattest up; plugins share no code, so the box keeps a copy. A descent counts as flat.
 */
const GRADE_COLOURS = [
  { below: 2, colour: '#8fbf5a' },
  { below: 4, colour: '#f2cd2f' },
  { below: 6, colour: '#f0962a' },
  { below: 8, colour: '#df4b2b' },
  { below: 10, colour: '#a11d2b' },
  { below: Number.POSITIVE_INFINITY, colour: '#6a1b6e' },
] as const;

/** The colour of a gradient in %, as the route profile colours it. */
export function gradeColour(percent: number): string {
  return (GRADE_COLOURS.find(({ below }) => percent < below) ?? GRADE_COLOURS[5]).colour;
}

/**
 * The colour of a gradient readout on a dark HUD card: matches `gradeColour` up to 8 %, and lifts
 * the darkest crimson/purple bands so steep climbs stay readable from trainer distance.
 */
export function gradeTextColour(percent: number): string {
  if (percent < 8) return gradeColour(percent);
  return percent < 10 ? '#e05263' : '#c084fc';
}

/** A corner of the elevation profile, where the remaining/total distance sits. */
export type DistanceCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

/** Tried in this order; on a tie the first wins, so a flat route keeps the distance at the top right. */
const CORNERS: readonly DistanceCorner[] = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];

/** The size of the distance label and its distance from the profile's edges, in drawing px. */
export interface LabelBox {
  readonly width: number;
  readonly height: number;
  readonly inset: { readonly x: number; readonly y: number };
}

/**
 * The corner of a profile of `width` × `height` where the distance label collides least with the
 * drawn elevation: every px column of the label counts 1 where the elevation line crosses it, and
 * the share of it the terrain fills, weighted by how strongly the fill shows there (it fades out
 * towards the foot). On a climb that is the top left, on a descent the top right, on a route high
 * all along the foot.
 */
export function distanceCorner(
  line: readonly Point[],
  width: number,
  height: number,
  label: LabelBox,
): DistanceCorner {
  if (line.length === 0) return 'top-right';
  const shows = (y: number) => 1 - y / height;
  const cost = (corner: DistanceCorner) => {
    const left = corner.endsWith('left') ? label.inset.x : width - label.inset.x - label.width;
    const top = corner.startsWith('top') ? label.inset.y : height - label.inset.y - label.height;
    const bottom = top + label.height;
    let sum = 0;
    for (let x = Math.max(0, left); x <= Math.min(width, left + label.width); x += 1) {
      const y = profileYAt(line, x) ?? height;
      if (y >= top && y <= bottom) sum += 1;
      const from = Math.max(y, top);
      if (from < bottom)
        sum += ((bottom - from) / label.height) * ((shows(from) + shows(bottom)) / 2);
    }
    return sum;
  };
  let best = CORNERS[0] as DistanceCorner;
  let least = cost(best);
  for (const corner of CORNERS.slice(1)) {
    const c = cost(corner);
    if (c < least - 1e-9) {
      best = corner;
      least = c;
    }
  }
  return best;
}

/** The grade colour and extent of one stretch of the profile. */
export interface ProfileStretch {
  readonly colour: string;
  /** Where it starts and ends along the route, 0 to 1. */
  readonly from: number;
  readonly to: number;
}

/**
 * Linearly interpolates the vertical coordinate `y` on a monotonically increasing `x` polyline at
 * horizontal position `x`, clamped at the ends. Keeps the rider dot riding on the elevation curve.
 */
export function profileYAt(line: readonly Point[], x: number): number | undefined {
  if (line.length === 0) return undefined;
  const first = line[0] as Point;
  const last = line.at(-1) as Point;
  if (x <= first.x) return first.y;
  if (x >= last.x) return last.y;
  for (let i = 0; i < line.length - 1; i += 1) {
    const a = line[i] as Point;
    const b = line[i + 1] as Point;
    if (x >= a.x && x <= b.x) {
      const span = b.x - a.x;
      if (span <= 0) return a.y;
      return a.y + ((x - a.x) / span) * (b.y - a.y);
    }
  }
  return last.y;
}

/**
 * The elevation profile of a route `distance` m long from its evenly spaced elevations, as
 * stretches between neighbouring samples in a `width` × `height` drawing, each coloured by its
 * gradient, and the line along their tops.
 */
export function profileOf(
  elevations: readonly number[],
  distance: number,
  width: number,
  height: number,
): { readonly stretches: ProfileStretch[]; readonly line: Point[] } {
  if (elevations.length < 2) return { stretches: [], line: [] };
  const low = Math.min(...elevations);
  const high = Math.max(...elevations);
  // A flat route still shows a little ground; a steep one fills the height.
  const span = Math.max(high - low, 20);
  const step = distance / (elevations.length - 1);
  const top = 4;
  const at = (index: number): Point => ({
    x: (index / (elevations.length - 1)) * width,
    y: top + (1 - ((elevations[index] ?? low) - low) / span) * (height - top - 2),
  });
  const line = elevations.map((_, index) => at(index));
  const stretches = line.slice(1).map((_, i) => {
    const grade = step > 0 ? (((elevations[i + 1] ?? 0) - (elevations[i] ?? 0)) / step) * 100 : 0;
    return {
      colour: gradeColour(grade),
      from: i / (elevations.length - 1),
      to: (i + 1) / (elevations.length - 1),
    };
  });
  return { stretches, line };
}

/** m between two places, on a sphere: enough to look ahead along a track. */
function metresBetween(a: Place, b: Place): number {
  const east = Math.cos((((a.latitude + b.latitude) / 2) * Math.PI) / 180);
  const dx = (b.longitude - a.longitude) * east * METRES_PER_DEGREE;
  const dy = (b.latitude - a.latitude) * METRES_PER_DEGREE;
  return Math.hypot(dx, dy);
}

/** Degrees clockwise from north, from `from` toward `to`. */
function bearingBetween(from: Place, to: Place): number {
  const east = Math.cos((from.latitude * Math.PI) / 180);
  const degrees =
    (Math.atan2((to.longitude - from.longitude) * east, to.latitude - from.latitude) * 180) /
    Math.PI;
  return (degrees + 360) % 360;
}

/**
 * The direction of travel at the point `index` of `track`, in degrees clockwise from north: toward
 * the point about `ahead` m further on. Short enough that a hairpin does not turn the map across
 * the road before the rider reaches it; long enough that GPS jitter does not shake it.
 */
export function headingAt(track: readonly Place[], index: number, ahead = 50): number {
  const from = track[index];
  if (!from) return 0;
  let to = from;
  let travelled = 0;
  for (let i = index + 1; i < track.length && travelled < ahead; i += 1) {
    const next = track[i] as Place;
    travelled += metresBetween(to, next);
    to = next;
  }
  if (metresBetween(from, to) >= 1) {
    return bearingBetween(from, to);
  }
  // Looking `ahead` folded back onto `from` (e.g. approaching a U-turn): face the road right ahead.
  for (let i = index + 1; i < track.length; i += 1) {
    const next = track[i] as Place;
    if (metresBetween(from, next) >= 1) return bearingBetween(from, next);
  }
  // At the end (or only stationary points remain): keep the direction the track came from.
  for (let i = index - 1; i >= 0; i -= 1) {
    const before = track[i] as Place;
    if (metresBetween(before, from) >= 1) return bearingBetween(before, from);
  }
  return 0;
}

/** `[west, south], [east, north]` bounds of `places` for fitting a map view; none when empty. */
export function boundsOf(
  places: readonly Place[],
): [[number, number], [number, number]] | undefined {
  if (places.length === 0) return undefined;
  let minLon = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  for (const { latitude, longitude } of places) {
    if (longitude < minLon) minLon = longitude;
    if (longitude > maxLon) maxLon = longitude;
    if (latitude < minLat) minLat = latitude;
    if (latitude > maxLat) maxLat = latitude;
  }
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

/** Where a pointer lies closest to a projected polyline: screen distance in px and m along it. */
export interface PolylineHit {
  readonly px: number;
  readonly distance: number;
}

/**
 * Projects `places` into viewport pixels and finds the closest point on any segment to `click`,
 * linearly interpolating cumulative `distance` along that segment.
 */
export function nearestOnPolyline(
  click: Point,
  places: readonly MeasuredPlace[],
  project: (place: Place) => Point,
): PolylineHit | undefined {
  if (places.length === 0) return undefined;
  if (places.length === 1) {
    const only = places[0] as MeasuredPlace;
    const p = project(only);
    return { px: Math.hypot(click.x - p.x, click.y - p.y), distance: only.distance };
  }
  let best: PolylineHit | undefined;
  let pa = project(places[0] as MeasuredPlace);
  for (let i = 0; i < places.length - 1; i += 1) {
    const a = places[i] as MeasuredPlace;
    const b = places[i + 1] as MeasuredPlace;
    const pb = project(b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const squared = dx * dx + dy * dy;
    const t =
      squared > 0
        ? Math.min(1, Math.max(0, ((click.x - pa.x) * dx + (click.y - pa.y) * dy) / squared))
        : 0;
    const px = Math.hypot(click.x - (pa.x + t * dx), click.y - (pa.y + t * dy));
    if (!best || px < best.px) {
      best = {
        px,
        distance: t >= 1 ? b.distance : a.distance + t * (b.distance - a.distance),
      };
    }
    pa = pb;
  }
  return best;
}

/** Another video route drawn on the big map, with its world target and measured track points. */
export interface OtherMapTrack<W = unknown> {
  readonly id: string;
  readonly title: string;
  readonly world: W;
  readonly places: readonly MeasuredPlace[];
}

export type PickedMapTarget<W = unknown> =
  | { readonly kind: 'active'; readonly distance: number; readonly px: number }
  | {
      readonly kind: 'other';
      readonly id: string;
      readonly title: string;
      readonly world: W;
      readonly distance: number;
      readonly px: number;
    };

/** Maximum pointer distance (px) within which a click snaps onto a shown route or video track. */
export const MAX_MAP_HIT_PX = 40;
/** Within this distance (px) of the active route, shared roads stay on the active route. */
const ACTIVE_PRIORITY_PX = 12;
const ACTIVE_TIE_MARGIN_PX = 8;

/**
 * Chooses which shown track a click on the big map hits: the active route or another video on the
 * device. Where another video runs along the same road as the active route, clicking that road
 * stays on the active route; clicking a branch of another video switches onto it.
 */
export function pickMapTarget<W>(
  click: Point,
  project: (place: Place) => Point,
  active: readonly MeasuredPlace[] | undefined,
  others: readonly OtherMapTrack<W>[],
  maxPx = MAX_MAP_HIT_PX,
): PickedMapTarget<W> | undefined {
  const activeCandidate = active ? nearestOnPolyline(click, active, project) : undefined;
  const activeHit = activeCandidate && activeCandidate.px <= maxPx ? activeCandidate : undefined;

  let otherHit: (PickedMapTarget<W> & { readonly kind: 'other' }) | undefined;
  for (const video of others) {
    const found = nearestOnPolyline(click, video.places, project);
    if (!found || found.px > maxPx) continue;
    if (!otherHit || found.px < otherHit.px) {
      otherHit = {
        kind: 'other',
        id: video.id,
        title: video.title,
        world: video.world,
        distance: found.distance,
        px: found.px,
      };
    }
  }

  if (
    activeHit &&
    (!otherHit ||
      activeHit.px <= otherHit.px ||
      (activeHit.px <= ACTIVE_PRIORITY_PX && activeHit.px <= otherHit.px + ACTIVE_TIE_MARGIN_PX))
  ) {
    return { kind: 'active', distance: activeHit.distance, px: activeHit.px };
  }
  return (
    otherHit ??
    (activeHit ? { kind: 'active', distance: activeHit.distance, px: activeHit.px } : undefined)
  );
}
