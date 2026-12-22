// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  activityStateChangedEvent,
  GODOT_VIEW_KEY,
  godotViewStartService,
  godotViewState,
  godotViewStopService,
  godotViewTimetableService,
  physicsStateBatchEvent,
  roadWindowCloseService,
  roadWindowOpenService,
  roadWindowState,
  roadWindowTimetableService,
  uiPositionObservedEvent,
  uiTerrainObservedEvent,
} from '@ridrs/contracts';
import { createPhysicsPresentation, PRESENTATION_DEFAULTS } from '@ridrs/presentation';
import { WorldPublisher } from '@ridrs/ride';
import type { UiContext } from '@ridrs/ui-sdk';
import { GodotLink } from './godot-view.ts';
import { RoadWindowLink } from './road-window.ts';
import { type RiddenRoute, routeFrame } from './route-frame.ts';
import { bindRoadWindow, gapInput } from './route-inputs.ts';
import { createRouteOverlay, type RouteSurface } from './route-overlay.ts';
import { createVideoOutput } from './route-video-output.ts';

/** The page clock as the host has it: epoch ms (`@ridrs/core`'s clock), as for the video world. */
const hostNow = () => performance.timeOrigin + performance.now();

/** One owner for all subscriptions and renderers, including a route joined mid-ride. */
export function startRouteSession(ctx: UiContext, route: RiddenRoute, surface: RouteSurface) {
  const { area, videoCanvas, placed, turns, setNative, setGodot, setGap, setRiding } = surface;
  const { track } = route;
  const presentation = createPhysicsPresentation(ctx.events);
  let jump = 0;
  let startDistance = 0;
  let running = false;
  let edition: Extract<ActivityState, { state: 'running' }>['world'];
  const publisher = new WorldPublisher(track, {
    terrain: ({ samples, ...window }) =>
      ctx.events.publish(uiTerrainObservedEvent, {
        ...window,
        samples: [...samples],
        ...(jump ? { jump } : {}),
      }),
    position: (position) =>
      ctx.events.publish(uiPositionObservedEvent, { ...position, ...(jump ? { jump } : {}) }),
  });
  // The road, the terrain and their structures, drawn by Godot under the page (ADR 0166).
  const godotView = new GodotLink(
    {
      start: (request) => ctx.call(godotViewStartService, request),
      timetable: (table) => ctx.call(godotViewTimetableService, table),
      stop: () => ctx.call(godotViewStopService, {}),
    },
    { route: route.routeUrl, ...(route.terrainUrl ? { terrain: route.terrainUrl } : {}) },
    (error) => ctx.logger.warn(`Godot's road of "${route.id}" failed`, error),
  );
  const stopGodot = ctx.state.watch(godotViewState, ({ entries }) => {
    const shown = godotView.view(entries.get(GODOT_VIEW_KEY));
    area.current?.setAttribute('data-godot', shown.kind);
    setGodot(shown);
  });
  // The road window beside the video, opened and closed by G (ADR 0162).
  const roadWindow = new RoadWindowLink(
    {
      open: (request) => ctx.call(roadWindowOpenService, request),
      timetable: (table) => ctx.call(roadWindowTimetableService, table),
      close: () => ctx.call(roadWindowCloseService, {}),
    },
    route,
    (error) => ctx.logger.warn(`The road window of "${route.id}" failed`, error),
  );
  const stopRoadWindow = ctx.state.watch(roadWindowState, ({ entries }) =>
    roadWindow.view(entries.get('window')),
  );

  const unbind = bindRoadWindow(roadWindow);
  const video = createVideoOutput(ctx, route, area, videoCanvas, setNative);
  let ended = false;
  const subscriptions: Array<() => void> = [];
  function end() {
    if (ended) return;
    ended = true;
    running = false;
    for (const cancel of subscriptions) cancel();
    presentation.dispose();
    unbind();
    stopRoadWindow();
    stopGodot();
    roadWindow.dispose();
    godotView.dispose();
    video.dispose();
  }
  let session: string | undefined;
  const stopWatching = ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
    publisher.rideState(payload);
    running = payload.state === 'running';
    setRiding(running);
    edition = 'world' in payload ? payload.world : undefined;
    const landing = edition?.road?.jump;
    if (landing && jump !== landing.count) {
      jump = landing.count;
      startDistance = landing.odometer - landing.to;
      publisher.mount(startDistance, landing.odometer);
      setGap(undefined);
    }
    session = 'sessionId' in payload ? payload.sessionId : undefined;

    if (payload.state === 'finished') end();
  });
  // A newly subscribed listener can receive a finished ride synchronously.
  if (ended) {
    stopWatching();
    return end;
  }
  subscriptions.push(stopWatching);
  // A ride that switched to this route mid-ride starts it at the distance it had (ADR 0108).
  const initial = presentation.at(Number.MAX_SAFE_INTEGER);
  const odometer =
    initial.status === 'available' && initial.sessionId === session ? initial.distance : 0;
  if (!jump)
    startDistance = route.clock ? (edition?.road?.joinedAt ?? 0) - (edition?.entry ?? 0) : odometer;
  publisher.mount(startDistance, odometer);
  // Before any subscription: the bridge hands a new subscriber the latest batch at once.
  let shownDistance = Number.NaN;
  /** The distance a presented state gives, as the frames follow it: else `held` holds. */
  const distanceOf = (shown: ReturnType<typeof presentation.at>, held: number) =>
    shown.status === 'available' && shown.sessionId === session
      ? Math.max(edition?.road?.jump?.to ?? 0, shown.distance - startDistance)
      : Number.isNaN(held)
        ? 0
        : held;
  // With every physics batch the layer gets the video time as far as the presented state is known.
  // So does the road window, the rider's distance.
  const stopBatches = ctx.events.subscribe(physicsStateBatchEvent, ({ payload }) => {
    if (ended) return;
    const newest = payload.samples.at(-1)?.at;
    if (newest === undefined) return;
    const to = newest + PRESENTATION_DEFAULTS.renderDelayMs;
    const held = shownDistance;
    const distanceAt = (time: number) => distanceOf(presentation.at(time), held);
    video.timetable(distanceAt, Math.min(hostNow(), to), to);
    roadWindow.timetable(distanceAt, Math.min(hostNow(), to), to);
    const box = area.current?.getBoundingClientRect();
    godotView.timetable(distanceAt, Math.min(hostNow(), to), to, {
      x: box?.left ?? 0,
      y: box?.top ?? 0,
      width: box?.width ?? 0,
      height: box?.height ?? 0,
    });
  });
  const overlay = createRouteOverlay(surface, track.length);
  const ride = () => ({ running, edition, session });
  function show(distance: number, time: number, speed: number) {
    shownDistance = distance;
    const plan = routeFrame(route, placed.current, distance, speed);
    overlay(plan, route.clock ? gapInput(ctx, route, ride, video.availability, plan) : undefined);
    video.draw(plan, time);
  }
  show(Math.max(0, odometer - startDistance), 0, 0);
  const stopFrames = ctx.frames.onFrame((frame) => {
    if (ended) return;
    const shown = presentation.at(frame.time);
    const ours = shown.status === 'available' && shown.sessionId === session;
    const distance = distanceOf(shown, shownDistance);
    show(distance, frame.time, ours ? shown.speed : 0);
    if (running && ours) turns.current?.(distance, shown.speed, jump);
    if (!ours || shown.distance >= (edition?.road?.jump?.odometer ?? 0)) publisher.frame(shown);
  });
  subscriptions.push(stopFrames, stopBatches);
  return end;
}
