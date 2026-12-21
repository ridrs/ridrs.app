// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type RouteJunction,
  type RouteOffer,
  type RouteReversal,
  routeJunctionsState,
  routeOfferState,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { loadDownloadedRoute, prepareVideo } from '@ridrs/video-playback';
import { useEffect, useMemo, useState } from 'react';
import type { TurnOption } from './junction-choice.ts';

/** A way onto another route with the files of its offer: what readying and preloading need. */
export interface TurnTarget extends TurnOption {
  readonly files: Readonly<Record<string, string>>;
  /** m the route runs, as its offer says. */
  readonly length: number;
}

/** The videos readied in this page to be joined in the middle (ADR 0161), by offer key. */
const readied = new Set<string>();

/**
 * The junctions of the ride's route (ADR 0169) and the ways onto routes that are on the device,
 * each usable once its video is readied to be joined in the middle: readied here one after the
 * other in the order of the junctions, a fragmented video getting its fragment index (T7).
 */
export function useTurns(
  ctx: UiContext,
  landscape: string,
  route: string | undefined,
): {
  readonly junctions: readonly RouteJunction[];
  readonly reversals: readonly RouteReversal[];
  readonly usable: ReadonlyMap<string, TurnTarget>;
} {
  const [offers, setOffers] = useState<ReadonlyMap<string, RouteOffer>>(new Map());
  const [all, setAll] = useState<
    ReadonlyMap<string, { junctions: RouteJunction[]; reversals: RouteReversal[] }>
  >(new Map());
  const [ready, setReady] = useState<ReadonlySet<string>>(() => new Set(readied));
  useEffect(
    () => ctx.state.watch(routeOfferState, ({ entries }) => setOffers(new Map(entries))),
    [ctx],
  );
  useEffect(
    () => ctx.state.watch(routeJunctionsState, ({ entries }) => setAll(new Map(entries))),
    [ctx],
  );
  const key = useMemo(
    () =>
      route === undefined
        ? undefined
        : [...offers.values()].find(
            (offer) => offer.world.landscape === landscape && offer.world.route === route,
          )?.id,
    [offers, landscape, route],
  );
  const junctions = useMemo(
    () => (key === undefined ? [] : (all.get(key)?.junctions ?? [])),
    [all, key],
  );
  const reversals = useMemo(
    () => (key === undefined ? [] : (all.get(key)?.reversals ?? [])),
    [all, key],
  );
  const targets = useMemo(() => {
    const found = new Map<string, TurnTarget>();
    // In the order the rider comes to them: the ways at junctions, then the roads to turn round onto.
    const ways = [
      ...junctions.flatMap(({ options }) =>
        options.map(({ offer, side, remaining }) => ({ offer, side, remaining })),
      ),
      ...reversals.map(({ offer }) => ({ offer, side: 'straight' as const, remaining: undefined })),
    ];
    for (const way of ways) {
      const offer = offers.get(way.offer);
      const availability = offer?.availability;
      if (!offer || availability?.state !== 'ready' || !availability.files || found.has(way.offer))
        continue;
      found.set(way.offer, {
        offer: way.offer,
        title: offer.title,
        side: way.side,
        remaining: way.remaining ?? offer.distance,
        world: offer.world,
        files: availability.files,
        length: offer.distance,
      });
    }
    return found;
  }, [junctions, reversals, offers]);
  // The targets change with every offer's progress; the readying only with their files.
  const signature = JSON.stringify([...targets].map(([key, { files }]) => [key, files]));
  useEffect(() => {
    const videos = JSON.parse(signature) as [string, Record<string, string>][];
    let current = true;
    void (async () => {
      for (const [key, files] of videos) {
        if (!current) return;
        if (readied.has(key)) continue;
        try {
          await prepareVideo((await loadDownloadedRoute(key, files)).videoUrl);
          if (!current) return;
          readied.add(key);
          setReady(new Set(readied));
        } catch (error) {
          ctx.logger.warn(`The video "${key}" could not be readied to be turned onto`, error);
        }
      }
    })();
    return () => {
      current = false;
    };
  }, [ctx, signature]);
  const usable = useMemo(() => {
    const kept = new Map<string, TurnTarget>();
    for (const [key, target] of targets) {
      if (ready.has(key)) kept.set(key, target);
    }
    return kept;
  }, [targets, ready]);
  return { junctions, reversals, usable };
}

/**
 * A route opened ahead, before the rider turns onto it (ADR 0169): its video read ahead in its
 * worker from the second the rider will join it. The world takes it when the ride switches to
 * that route; one not taken is closed when another is opened ahead.
 */
export class Preloads<T extends { readonly video: { close(): void } }> {
  private pending: { readonly route: string; readonly loaded: Promise<T> } | undefined;

  /** Opens `route` ahead by `load`, closing one opened before that is another; nothing for none. */
  open(route: string | undefined, load: () => Promise<T>): void {
    if (this.pending?.route === route) return;
    this.drop();
    if (route === undefined) return;
    const loaded = load();
    loaded.catch(() => undefined);
    this.pending = { route, loaded };
  }

  /** The route opened ahead, now the world's to close; none if another (closed now) or none was. */
  take(route: string): Promise<T> | undefined {
    if (this.pending?.route !== route) {
      this.drop();
      return undefined;
    }
    const { loaded } = this.pending;
    this.pending = undefined;
    return loaded;
  }

  drop(): void {
    const dropped = this.pending;
    this.pending = undefined;
    dropped?.loaded.then(
      (route) => route.video.close(),
      () => undefined,
    );
  }
}
