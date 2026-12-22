// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  type RideWorld,
  type RouteOffer,
  routeOfferState,
  type WorldPosition,
} from '@ridrs/contracts';
import {
  besideControl,
  entryNamed,
  findControl,
  listedOffers,
  parseTimedTrack,
  parseTrackPositions,
  plausibleTrack,
  type TrackPosition,
} from '@ridrs/ride';
import type { UiContext } from '@ridrs/ui-sdk';
import { useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { locateOnTrack, type MeasuredPlace, measureTrack, thin, trackOffset } from './route.ts';

/** The route of the ride: the offer whose world route the running ride rides; none for a free ride. */
export function useRideRoute(ctx: UiContext): RouteOffer | undefined {
  const [route, setRoute] = useState<string>();
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) =>
        setRoute(payload.state === 'idle' ? undefined : payload.world?.route),
      ),
    [ctx],
  );
  const offers = useStateEntries(ctx, routeOfferState);
  return useMemo(
    () =>
      route === undefined
        ? undefined
        : [...offers.values()].find((offer) => offer.world?.route === route),
    [route, offers],
  );
}

/**
 * m along the ride's route where the ride joined it: a turn onto another video joins it at a
 * junction (ADR 0169); 0 for a route ridden from its start.
 */
export function useRideEntry(ctx: UiContext): number {
  const [entry, setEntry] = useState(0);
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) =>
        setEntry(
          payload.state === 'idle'
            ? 0
            : (payload.world?.road?.jump?.to ?? payload.world?.entry ?? 0),
        ),
      ),
    [ctx],
  );
  return entry;
}

/** The file of a downloaded GPX route that holds its line (ADR 0153), as the route world reads it. */
const ROUTE_FILE = 'route.gpx';

/**
 * Where the route's GPX track runs: from a video's ride package (ADR 0094) as the video world
 * reads it, the control file naming the track; from a GPX route (ADR 0153), which has no control
 * file, its `route.gpx`. None while it loads, and none when the route is not on the device or has
 * no track.
 */
export function useTrack(offer: RouteOffer | undefined): TrackPosition[] | undefined {
  const files = offer?.availability.state === 'ready' ? offer.availability.files : undefined;
  const [track, setTrack] = useState<TrackPosition[]>();
  useEffect(() => {
    setTrack(undefined);
    if (!files) return undefined;
    let current = true;
    const paths = Object.keys(files);
    const read = async (path: string) =>
      new Uint8Array(await (await fetch(files[path] ?? '')).arrayBuffer());
    (async () => {
      const found = files['playback.json'] ? undefined : await findControl(paths, read);
      const gpx = found
        ? entryNamed(paths, besideControl(found.path, found.control.gpx))
        : entryNamed(paths, ROUTE_FILE);
      if (!gpx) return;
      const positions = parseTrackPositions(new TextDecoder().decode(await read(gpx)));
      if (current && positions.length > 1) setTrack(positions);
    })().catch(() => {
      // A track that cannot be read leaves the map out; the rest of the box stays.
    });
    return () => {
      current = false;
    };
  }, [files]);
  return track;
}

/**
 * m the route's track runs ahead of the odometer, from where the world puts the rider: a cut of
 * the video skips road the track runs along and the odometer never counts. 0 before the first
 * position, on a new track and when a new ride starts its odometer again; on a track joined at
 * `entry` m (ADR 0169) the rider is looked for there.
 */
export function useTrackOffset(
  track: readonly MeasuredPlace[] | undefined,
  position: WorldPosition | undefined,
  entry = 0,
): number {
  const [offset, setOffset] = useState(0);
  const last = useRef<{ track: readonly MeasuredPlace[]; distance: number }>(undefined);
  useEffect(() => {
    if (!track || !position) return;
    const before = last.current;
    const same = before?.track === track && position.distance >= before.distance;
    const switched = before !== undefined && before.track !== track;
    setOffset((previous) => {
      if (same) {
        return trackOffset(track, position, previous);
      }
      if (!switched && locateOnTrack(track, position, position.distance) !== undefined) {
        return trackOffset(track, position, 0);
      }
      return trackOffset(track, position, entry - position.distance);
    });
    last.current = { track, distance: position.distance };
  }, [track, position, entry]);
  return track && position ? offset : 0;
}

/** Another downloaded video route on the device, ready to be drawn and clicked on the big map. */
export interface OtherVideoTrack {
  readonly id: string;
  readonly title: string;
  readonly world: RideWorld;
  readonly places: readonly MeasuredPlace[];
}

const MAX_OTHER_POINTS = 1000;

const cachedVideoTracks = new Map<
  string,
  { readonly signature: string; readonly places: readonly MeasuredPlace[] }
>();

async function readVideoPlaces(
  files: Readonly<Record<string, string>>,
): Promise<readonly MeasuredPlace[] | undefined> {
  const paths = Object.keys(files);
  const read = async (path: string) =>
    new Uint8Array(await (await fetch(files[path] ?? '')).arrayBuffer());
  const found = files['playback.json'] ? undefined : await findControl(paths, read);
  const gpx = found
    ? entryNamed(paths, besideControl(found.path, found.control.gpx))
    : entryNamed(paths, ROUTE_FILE);
  if (!gpx) return undefined;
  const text = new TextDecoder().decode(await read(gpx));
  const timed = parseTimedTrack(text);
  if (timed.length >= 2) {
    const { track } = plausibleTrack(timed);
    const measured: MeasuredPlace[] = track.points.map((point, index) => ({
      latitude: point.latitude,
      longitude: point.longitude,
      distance: track.distances[index] ?? 0,
    }));
    return thin(measured, MAX_OTHER_POINTS);
  }
  const positions = parseTrackPositions(text);
  return positions.length >= 2 ? thin(measureTrack(positions), MAX_OTHER_POINTS) : undefined;
}

/** Whether at least one downloaded standalone video route is on the device. */
export function useHasReadyVideos(ctx: UiContext): boolean {
  const offers = useStateEntries(ctx, routeOfferState);
  return useMemo(
    () =>
      listedOffers(offers.values()).some(
        (offer) =>
          offer.kind === 'video' &&
          offer.availability.state === 'ready' &&
          offer.availability.files,
      ),
    [offers],
  );
}

/**
 * The tracks of all other downloaded standalone video routes on the device (`listedOffers`, ADR 0176),
 * loaded lazily once `enabled` (when the rider opens the big map) and cached across openings. Each
 * point carries its plausible distance in m along the video's track, matching `RideWorld.entry` (ADR 0169).
 */
export function useOtherVideoTracks(
  ctx: UiContext,
  activeOfferId: string | undefined,
  enabled: boolean,
): readonly OtherVideoTrack[] {
  const offers = useStateEntries(ctx, routeOfferState);
  const candidates = useMemo(
    () =>
      listedOffers(offers.values())
        .filter(
          (
            offer,
          ): offer is RouteOffer & {
            readonly availability: {
              readonly state: 'ready';
              readonly files: Record<string, string>;
            };
          } =>
            offer.kind === 'video' &&
            offer.id !== activeOfferId &&
            offer.availability.state === 'ready' &&
            offer.availability.files !== undefined,
        )
        .sort((a, b) => a.id.localeCompare(b.id)),
    [offers, activeOfferId],
  );
  const signature = useMemo(
    () =>
      enabled
        ? JSON.stringify(candidates.map((c) => [c.id, c.title, c.world, c.availability.files]))
        : '',
    [candidates, enabled],
  );
  const [loaded, setLoaded] = useState<readonly OtherVideoTrack[]>([]);

  useEffect(() => {
    if (!enabled || signature === '') {
      setLoaded([]);
      return undefined;
    }
    let current = true;
    const entries = JSON.parse(signature) as [string, string, RideWorld, Record<string, string>][];
    Promise.all(
      entries.map(async ([id, title, world, files]): Promise<OtherVideoTrack | undefined> => {
        const fileSig = JSON.stringify(files);
        const hit = cachedVideoTracks.get(id);
        if (hit?.signature === fileSig) {
          return { id, title, world, places: hit.places };
        }
        try {
          const places = await readVideoPlaces(files);
          if (!places) return undefined;
          cachedVideoTracks.set(id, { signature: fileSig, places });
          return { id, title, world, places };
        } catch {
          return undefined;
        }
      }),
    ).then((tracks) => {
      if (current) {
        setLoaded(tracks.filter((item): item is OtherVideoTrack => item !== undefined));
      }
    });
    return () => {
      current = false;
    };
  }, [enabled, signature]);

  return loaded;
}
