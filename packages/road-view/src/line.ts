// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS, placeAt, type Track } from '@ridrs/ride';

/**
 * The line the road view draws a route along (ADR 0160): the GPX smoothed over the route's
 * distance. A route's GPX is often an OSM way resampled every 5 m, straight pieces with corners at
 * OSM's nodes, its heights rounded to 0.1 m; drawn as it is, the road's edges break at every
 * corner and the eye bobs on the heights' steps. The line is the GPX sampled every metre of its
 * distance, its place smoothed with a Gaussian of σ `LINE.sigma` m and its height of σ
 * `LINE.elevationSigma` m. It keeps the GPX's distance: the line at `d` m is the GPX around `d` m,
 * so the rider's place, the physics, the recording and the FIT stay the GPX's; only the view
 * draws the line. Beyond the route's ends the GPX is continued by its point reflection, so a
 * straight end stays straight and the line reaches the ends.
 */
export const LINE = Object.freeze({
  /** m, σ of the Gaussian that smooths the place: corners spread over some 15 m. */
  sigma: 6,
  /** m, σ of the Gaussian that smooths the height: steps of 0.1 m become a slope. */
  elevationSigma: 25,
  /** Samples of 1 m kept together. */
  chunk: 256,
  /** Chunks kept, the least recently used dropped: 8 km of line. */
  chunks: 32,
});

const PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;

/** A place on the line: WGS 84 degrees and m above sea level. */
export interface LinePlace {
  readonly latitude: number;
  readonly longitude: number;
  readonly elevation: number;
}

/** A Gaussian of σ `sigma` samples, truncated at 3 σ and normalised. */
function kernel(sigma: number): Float64Array {
  const reach = Math.ceil(3 * sigma);
  const weights = new Float64Array(2 * reach + 1);
  let sum = 0;
  for (let k = -reach; k <= reach; k += 1) {
    const weight = Math.exp(-0.5 * (k / sigma) ** 2);
    weights[k + reach] = weight;
    sum += weight;
  }
  return weights.map((weight) => weight / sum);
}

const PLACE = kernel(LINE.sigma);
const HEIGHT = kernel(LINE.elevationSigma);
const REACH = (HEIGHT.length - 1) / 2;

/**
 * The smoothed line of one track, computed in chunks of `LINE.chunk` m as the view needs them.
 * Every metre's sample depends only on the GPX around it, never on which chunk asked first.
 */
export class SmoothLine {
  private readonly cache = new Map<number, Float64Array>();

  constructor(readonly track: Track) {}

  /** The GPX at `distance`, continued beyond its ends by its point reflection. */
  private raw(distance: number): LinePlace {
    const length = this.track.length;
    if (distance >= 0 && distance <= length) return placeAt(this.track, distance);
    const end = distance < 0 ? 0 : length;
    const mirrored = placeAt(this.track, Math.min(length, Math.max(0, 2 * end - distance)));
    const at = placeAt(this.track, end);
    return {
      latitude: 2 * at.latitude - mirrored.latitude,
      longitude: 2 * at.longitude - mirrored.longitude,
      elevation: 2 * at.elevation - mirrored.elevation,
    };
  }

  /** The samples of chunk `index`: latitude, longitude, elevation for each metre. */
  private chunkAt(index: number): Float64Array {
    const kept = this.cache.get(index);
    if (kept) {
      this.cache.delete(index);
      this.cache.set(index, kept);
      return kept;
    }
    const first = index * LINE.chunk;
    const raws: LinePlace[] = [];
    for (let k = first - REACH; k < first + LINE.chunk + REACH; k += 1) raws.push(this.raw(k));
    const samples = new Float64Array(LINE.chunk * 3);
    const placeReach = (PLACE.length - 1) / 2;
    for (let i = 0; i < LINE.chunk; i += 1) {
      let latitude = 0;
      let longitude = 0;
      let elevation = 0;
      for (let k = -placeReach; k <= placeReach; k += 1) {
        const raw = raws[i + REACH + k] as LinePlace;
        const weight = PLACE[k + placeReach] as number;
        latitude += weight * raw.latitude;
        longitude += weight * raw.longitude;
      }
      for (let k = -REACH; k <= REACH; k += 1) {
        elevation += (HEIGHT[k + REACH] as number) * (raws[i + REACH + k] as LinePlace).elevation;
      }
      samples[i * 3] = latitude;
      samples[i * 3 + 1] = longitude;
      samples[i * 3 + 2] = elevation;
    }
    this.cache.set(index, samples);
    if (this.cache.size > LINE.chunks) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return samples;
  }

  /** The sample at whole metre `k` (any integer, beyond the ends too). */
  sample(k: number): LinePlace {
    const index = Math.floor(k / LINE.chunk);
    const samples = this.chunkAt(index);
    const i = (k - index * LINE.chunk) * 3;
    return {
      latitude: samples[i] as number,
      longitude: samples[i + 1] as number,
      elevation: samples[i + 2] as number,
    };
  }

  /**
   * The line at `distance` m: a Catmull-Rom curve through its samples a metre apart, so that its
   * direction does not step at a sample either, as a camera looking along it would show.
   */
  at(distance: number): LinePlace {
    const k = Math.floor(distance);
    const t = distance - k;
    const b = this.sample(k);
    if (t === 0) return b;
    const a = this.sample(k - 1);
    const c = this.sample(k + 1);
    const d = this.sample(k + 2);
    const curve = (p0: number, p1: number, p2: number, p3: number) =>
      p1 +
      0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    return {
      latitude: curve(a.latitude, b.latitude, c.latitude, d.latitude),
      longitude: curve(a.longitude, b.longitude, c.longitude, d.longitude),
      elevation: curve(a.elevation, b.elevation, c.elevation, d.elevation),
    };
  }

  /** The direction of the line at whole metre `k`, seen from above: a unit vector, m east and north. */
  private headingAtSample(k: number): readonly [number, number] {
    const a = this.sample(k - 1);
    const b = this.sample(k + 1);
    const east = (b.longitude - a.longitude) * PER_DEGREE * Math.cos((b.latitude * Math.PI) / 180);
    const north = (b.latitude - a.latitude) * PER_DEGREE;
    const length = Math.hypot(east, north);
    return length < 1e-9 ? [0, 1] : [east / length, north / length];
  }

  /** The direction of the line at `distance` m, seen from above: a unit vector, m east and north. */
  heading(distance: number): readonly [number, number] {
    const k = Math.floor(distance);
    const f = distance - k;
    const a = this.headingAtSample(k);
    if (f === 0) return a;
    const b = this.headingAtSample(k + 1);
    const east = a[0] + (b[0] - a[0]) * f;
    const north = a[1] + (b[1] - a[1]) * f;
    const length = Math.hypot(east, north);
    return length < 1e-9 ? a : [east / length, north / length];
  }

  /** The degrees the line turns over the metre around whole metre `k`, either way. */
  turn(k: number): number {
    const [ae, an] = this.headingAtSample(k - 1);
    const [be, bn] = this.headingAtSample(k + 1);
    return (Math.abs(Math.atan2(ae * bn - an * be, ae * be + an * bn)) * 90) / Math.PI;
  }
}

const lines = new WeakMap<Track, SmoothLine>();

/** The smoothed line of `track`, made once per track. */
export function lineOf(track: Track): SmoothLine {
  let line = lines.get(track);
  if (!line) {
    line = new SmoothLine(track);
    lines.set(track, line);
  }
  return line;
}
