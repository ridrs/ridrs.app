// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  activityTeleportRequestedEvent,
  DEFAULT_HUD,
  HUD_KEY,
  hudSettingsState,
  physicsStateEvent,
  type WorldPosition,
  worldPositionEvent,
} from '@ridrs/contracts';
import { createPhysicsPresentation } from '@ridrs/presentation';
import type { UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useMemo, useState } from 'react';
import { HUD_PANEL_GLASS } from './hud-style.ts';
import { messages } from './i18n/index.ts';
import { useMapControls } from './map-controls.ts';
import { BigRouteMap } from './overview-map.tsx';
import {
  useHasReadyVideos,
  useRideEntry,
  useRideRoute,
  useTrack,
  useTrackOffset,
} from './ride-route.ts';
import { type MeasuredPlace, measureTrack, riderAt } from './route.ts';
import { SINGLE_LINE_TITLE, WIDTH } from './route-layout.ts';
import { RouteMap } from './route-map.tsx';
import {
  DISTANCE_TEXT,
  DRAWN,
  RouteDistance,
  RouteProfile,
  type RouteSummary,
} from './route-profile.tsx';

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
  const [position, setPosition] = useState<WorldPosition>();
  const [distance, setDistance] = useState<number>();
  const measured = useMemo(() => (track ? measureTrack(track) : undefined), [track]);
  const offset = useTrackOffset(measured, position, entry);
  // The maps and the profile measure along the track, cuts of the video included.
  const placed = useMemo(
    () => (position ? { ...position, distance: position.distance + offset } : undefined),
    [position, offset],
  );
  const { others, maximized, closeMap, onPickMapTarget, expand } = useMapControls(
    ctx,
    container,
    offer,
    hasVideos,
    entry,
    offset,
  );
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
      if (ended) closeMap();
      session = next;
      route = nextRoute;
    });
    const stopPosition = ctx.events.subscribe(worldPositionEvent, ({ payload }) =>
      setPosition(payload),
    );
    // A standalone state still supplies the profile when no batches are available.
    const stopState = ctx.events.subscribe(physicsStateEvent, ({ payload }) => {
      if (presented === undefined) setDistance(payload.distance);
    });
    const stopFrames = ctx.frames.onFrame(({ time }) => {
      if (!session || !route) return;
      const shown = presentation.at(time);
      if (
        shown.status !== 'available' ||
        shown.sessionId !== session ||
        shown.distance === presented
      )
        return;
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
  }, [ctx, closeMap]);

  const trackDistance = distance === undefined ? placed?.distance : distance + offset;
  const rider = useMemo(
    () => (measured && trackDistance !== undefined ? riderAt(measured, trackDistance) : undefined),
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

  return (
    <RoutePanel
      ctx={ctx}
      offer={offer}
      distance={trackDistance}
      measured={measured}
      rider={rider}
      onExpand={expand}
      onTeleport={(at) =>
        ctx.events.publish(activityTeleportRequestedEvent, { distance: Math.max(0, at - offset) })
      }
    />
  );
}

function RoutePanel({
  ctx,
  offer,
  distance,
  measured,
  rider,
  onExpand,
  onTeleport,
}: {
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
        // biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: The ride handles the map shortcut at document level, including when the HUD has no focus.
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
        <span
          data-testid="route-distance"
          style={{ ...DISTANCE_TEXT, alignSelf: 'flex-end', padding: '2px 12px 10px' }}
        >
          <RouteDistance
            mode={mode}
            distance={distance ?? 0}
            total={offer.distance}
            language={language}
          />
        </span>
      ) : null}
    </section>
  );
}

// Synthetic track for the offline map. Both the rider and the profile sit at kilometre twelve.
const previewTrack = (
  [
    [0, 0],
    [1, 1],
    [1, 2],
    [2, 3],
    [3, 2],
    [4, 3],
    [3, 4],
    [4, 5],
    [6, 6],
    [5, 7],
    [6, 8],
    [5, 9],
    [4, 8],
    [3, 9],
    [4, 10],
    [4, 11],
  ] as const
).map(([y, x], i) => ({ latitude: 46 + y / 100, longitude: 7 + x / 100, distance: i * 2000 }));

export function RoutePreview({ ctx }: { readonly ctx: UiContext }) {
  const offer = {
    title: 'Col de la Croix',
    distance: 30000,
    sparkline: [310, 320, 355, 410, 392, 410, 532, 611, 723, 706, 790, 890, 852, 680, 620, 560],
  };
  return (
    <RoutePanel
      ctx={ctx}
      offer={offer}
      distance={12000}
      measured={previewTrack}
      rider={previewTrack[6]}
    />
  );
}
