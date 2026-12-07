// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  activityStateChangedEvent,
  routeOfferState,
  uiPositionObservedEvent,
  uiTerrainObservedEvent,
} from '@ridrs/contracts';
import { createPhysicsPresentation } from '@ridrs/presentation';
import { buildTrack, parseRouteLine, type Track, WorldPublisher } from '@ridrs/ride';
import { createRoadView } from '@ridrs/road-view';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

/** The contribution id of the landscape in the manifest: a ride's world names it. */
const LANDSCAPE = 'landscape';

/** The file of a downloaded route that holds its line (ADR 0153, `download-route-gpx`). */
export const ROUTE_FILE = 'route.gpx';

/** The route of a running, paused or finished ride in this world; none for any other ride. */
function routeOf(ctx: UiContext, state: ActivityState): string | undefined {
  return 'world' in state && state.world?.landscape === `${ctx.pluginId}/${LANDSCAPE}` ? state.world.route : undefined;
}

/** A route ridden here: its name and its track. */
export interface RiddenRoute {
  readonly id: string;
  readonly title: string;
  readonly track: Track;
}

type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly message: string }
  | ({ readonly status: 'ready' } & RiddenRoute);

/** The route's track from the GPX of its downloaded offer; the offer's title before the GPX's name. */
export async function loadRoute(
  id: string,
  title: string | undefined,
  files: Readonly<Record<string, string>> | undefined,
): Promise<RiddenRoute> {
  const url = files?.[ROUTE_FILE];
  if (!url) {
    throw new Error(`The route "${id}" is not downloaded`);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`The GPX of the route "${id}" cannot be read (${response.status})`);
  }
  const line = parseRouteLine(await response.text());
  if (line.points.length < 2) {
    throw new Error(`The GPX of the route "${id}" has fewer than two points`);
  }
  return { id, title: title ?? line.title ?? id, track: buildTrack(line.points) };
}

/** What the app state said last about the route's offer: its title and its files once it is on the device. */
interface RouteFiles {
  readonly route: string;
  readonly title: string | undefined;
  readonly files: Readonly<Record<string, string>> | undefined;
}

/**
 * The files of the downloaded offer whose world names the route (ADR 0068): from the app state
 * `route.offer`, read anew only when that offer's key changed, not for another download's progress.
 */
function useRouteFiles(ctx: UiContext, id: string | undefined): RouteFiles | undefined {
  const [files, setFiles] = useState<RouteFiles>();
  useEffect(() => {
    if (id === undefined) {
      return undefined;
    }
    let first = true;
    let key: string | undefined;
    return ctx.state.watch(routeOfferState, ({ entries, changed }) => {
      key = [...entries].find(([, offer]) => offer.world.route === id)?.[0] ?? key;
      if (!first && (key === undefined || !changed.includes(key))) {
        return;
      }
      first = false;
      const offer = key === undefined ? undefined : entries.get(key);
      const availability = offer?.availability;
      const next = {
        route: id,
        title: offer?.title,
        files: availability?.state === 'ready' ? availability.files : undefined,
      };
      // Another change of the offer (its last ride, a favourite) keeps the route as it is ridden:
      // loaded anew, the world would take the ride's distance for the start of a switch.
      setFiles((last) =>
        last && last.route === next.route && last.title === next.title && last.files?.[ROUTE_FILE] === next.files?.[ROUTE_FILE]
          ? last
          : next,
      );
    });
  }, [ctx, id]);
  return files;
}

/** The ride's route, once the activity state names one of this world, and its track. */
function useRoute(ctx: UiContext): { readonly id: string | undefined; readonly loaded: Loaded } {
  const [id, setId] = useState<string>();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const routeFiles = useRouteFiles(ctx, id);
  useEffect(
    () => ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => setId(routeOf(ctx, payload))),
    [ctx],
  );
  useEffect(() => {
    // Not before the app state told about this route's files.
    if (id === undefined || routeFiles?.route !== id) {
      return undefined;
    }
    let current = true;
    setLoaded({ status: 'loading' });
    loadRoute(id, routeFiles.title, routeFiles.files).then(
      (route) => {
        if (current) setLoaded({ status: 'ready', ...route });
      },
      (error: unknown) => {
        ctx.logger.error(`Route "${id}" could not be loaded`, error);
        if (current) setLoaded({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [ctx, id, routeFiles]);
  return { id, loaded };
}

/**
 * The route world is the ride's sensor like every world (ADR 0044): every frame of the shell's
 * render clock it draws the road at the presented distance and tells the host the terrain ahead
 * and where the rider is, all from the route's GPX. It never steers the ride (rule 10).
 */
function useRouteWorld(ctx: UiContext, route: RiddenRoute) {
  const area = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const { track } = route;
    const presentation = createPhysicsPresentation(ctx.events);
    const publisher = new WorldPublisher(track, {
      terrain: ({ samples, ...window }) =>
        ctx.events.publish(uiTerrainObservedEvent, { ...window, samples: [...samples] }),
      position: (position) => ctx.events.publish(uiPositionObservedEvent, position),
    });
    let view: ReturnType<typeof createRoadView>;
    try {
      view = canvas.current ? createRoadView(canvas.current, track) : undefined;
    } catch (error) {
      ctx.logger.error(`The road of "${route.id}" cannot be drawn`, error);
    }
    let session: string | undefined;
    const stopWatching = ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      publisher.rideState(payload);
      session = 'sessionId' in payload ? payload.sessionId : undefined;
    });
    // A ride that switched to this route mid-ride starts it at the distance it had (ADR 0108).
    const initial = presentation.at(Number.MAX_SAFE_INTEGER);
    const startDistance = initial.status === 'available' && initial.sessionId === session ? initial.distance : 0;
    publisher.mount(startDistance);

    let shownAt = Number.NaN;
    let done = false;
    const show = (distance: number) => {
      view?.draw(distance);
      if (distance !== shownAt) {
        shownAt = distance;
        area.current?.setAttribute('data-distance', distance.toFixed(2));
      }
      if (!done && distance >= track.length) {
        done = true;
        setFinished(true);
      }
    };
    show(0);
    const stopFrames = ctx.frames.onFrame((frame) => {
      const shown = presentation.at(frame.time);
      if (shown.status === 'available' && shown.sessionId === session) {
        show(Math.max(0, shown.distance - startDistance));
      } else if (view) {
        view.draw(Number.isNaN(shownAt) ? 0 : shownAt);
      }
      publisher.frame(shown);
    });
    return () => {
      stopFrames();
      stopWatching();
      presentation.dispose();
      view?.dispose();
    };
  }, [ctx, route]);

  return { area, canvas, finished };
}

const OVERLAY = {
  position: 'absolute',
  left: '50%',
  top: '40%',
  transform: 'translateX(-50%)',
  padding: '8px 16px',
  borderRadius: 'var(--ridrs-radius)',
  background: 'rgb(11 18 32 / .7)',
  color: 'var(--ridrs-text)',
  font: '500 32px var(--ridrs-font-text)',
  pointerEvents: 'none',
} as const;

function RouteWorld({ ctx, route }: { readonly ctx: UiContext; readonly route: RiddenRoute }) {
  const text = useMessages(ctx, messages);
  const { area, canvas, finished } = useRouteWorld(ctx, route);
  return (
    <div
      ref={area}
      data-testid="route-world"
      data-route={route.id}
      data-route-title={route.title}
      data-route-length={route.track.length.toFixed(1)}
      style={{ position: 'absolute', inset: 0, background: 'rgb(204 224 240)' }}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={text.road(route.title)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
      />
      {finished ? (
        <div data-testid="route-finished" style={OVERLAY}>
          {text.complete}
        </div>
      ) : null}
    </div>
  );
}

function RouteLandscapeView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const { id, loaded } = useRoute(ctx);
  // Another world's ride, or a free ride: this landscape shows and tells nothing.
  if (id === undefined) {
    return null;
  }
  if (loaded.status !== 'ready') {
    return (
      <div
        data-testid="route-world"
        data-status={loaded.status}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          placeItems: 'center',
          background: 'var(--ridrs-bg)',
          color: 'var(--ridrs-text-muted)',
        }}
      >
        {loaded.status === 'loading' ? text.loading : text.cannotRide(loaded.message)}
      </div>
    );
  }
  return <RouteWorld key={loaded.id} ctx={ctx} route={loaded} />;
}

export const RouteLandscape: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<RouteLandscapeView ctx={ctx} />);
  return () => root.unmount();
};
