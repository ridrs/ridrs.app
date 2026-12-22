// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HttpClient, MediaFiles, RouteOffer } from '@ridrs/contracts';
import { ROUTE_LANDSCAPE } from '@ridrs/contracts';
import { readPlayback, skippableGaps } from '@ridrs/ride';

export interface Edition {
  revision: string;
  url: string;
  distance: number;
  ascent: number;
  missing: number;
  road: string;
  playback: string;
}
const encode = (value: string) => new TextEncoder().encode(value);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
async function digest(bytes: Uint8Array) {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

type Active = Pick<RouteOffer, 'distance' | 'ascent' | 'videos' | 'world'> & {
  files: Record<string, string>;
};

// New files live beside the old revision. Only the small marker is replaced, and only after
// both files match their hashes. Reopen the last complete pair if refresh fails.
export async function downloadRoad(
  id: string,
  edition: Edition,
  media: MediaFiles,
  http?: HttpClient,
  cancelled: () => boolean = () => false,
): Promise<Active> {
  const vid = id.split('/').at(-1) ?? '';
  if (!/^[\w-]{11}$/.test(vid)) throw new Error('Invalid video id');
  const root = 'videos/' + id + '/scenic-road/';
  const active = root + 'active.json';
  const open = async (meta: Edition, network: boolean): Promise<Active> => {
    if (
      !/^[a-f0-9]{64}$/.test(meta.revision) ||
      !meta.url.endsWith('/' + vid + '/road/' + meta.revision + '/')
    )
      throw new Error('Invalid road revision');
    const dir = root + meta.revision + '/';
    const read = async (name: string, hash: string) => {
      const bytes = await media.read(dir + name).catch(() => undefined);
      if (bytes && (await digest(bytes)) === hash) return bytes;
      if (!network || !http || cancelled()) throw new Error('Scenic road unavailable');
      const res = await http.request({ method: 'GET', url: meta.url + name });
      const body = encode(res.body);
      if (res.status !== 200 || (await digest(body)) !== hash)
        throw new Error('Scenic road checksum failed');
      if (cancelled()) throw new Error('Cancelled');
      await media.write(dir + name, body);
      return body;
    };
    await read('road.gpx', meta.road);
    const p = readPlayback(decode(await read('playback.json', meta.playback)), vid, meta.distance);
    const gaps = skippableGaps(p);
    const missing = p.segments.reduce(
      (sum, s) => (s.kind === 'road' ? sum + s.to_m - s.from_m : sum),
      0,
    );
    if (Math.abs(missing - meta.missing) > 0.001) throw new Error('Scenic video coverage mismatch');
    return {
      distance: p.length_m,
      ascent: meta.ascent,
      videos: { count: 1, share: 1 - missing / p.length_m, offers: [id] },
      world: {
        landscape: ROUTE_LANDSCAPE,
        route: id,
        road: { revision: meta.revision, gaps },
      },
      files: {
        'route.gpx': media.url(dir + 'road.gpx'),
        'playback.json': media.url(dir + 'playback.json'),
        ['scenic-road/' + meta.revision + '/road.gpx']: media.url(dir + 'road.gpx'),
        ['scenic-road/' + meta.revision + '/playback.json']: media.url(dir + 'playback.json'),
      },
    };
  };
  try {
    const next = await open(edition, true);
    if (cancelled()) throw new Error('Cancelled');
    const staging = active + '.' + crypto.randomUUID() + '.part';
    await media.write(staging, encode(JSON.stringify(edition)));
    try {
      if (cancelled()) throw new Error('Cancelled');
      await media.move(staging, active);
    } catch (error) {
      await media.remove(staging).catch(() => undefined);
      throw error;
    }
    return next;
  } catch (error) {
    const old = await media.read(active).catch(() => undefined);
    if (!old) throw error;
    return open(JSON.parse(decode(old)) as Edition, false);
  }
}
