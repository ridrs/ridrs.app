// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  definePlugin,
  physicsStateBatchEvent,
  uiPositionObservedEvent,
  uiTerrainObservedEvent,
  worldPositionEvent,
  worldTerrainPreviewEvent,
} from '@ridrs/contracts';
import { validatePosition, validateTerrainWindow } from './validate.ts';

/**
 * The driver of the UI landscape, the world sensor: validates every window the UI observed and
 * accepts a valid one as the external input `world.terrain-preview`, recorded and injected on
 * replay. An invalid window is dropped with `terrain-preview-rejected`. A sensor's revisions
 * ascend within a ride: every ride mounts its landscape anew, counting from 1. The driver numbers
 * the windows it accepts on its own, after the highest one on the bus, so they ascend for the
 * spatial layer across rides and after a continued ride's recorded ones. Where the UI shows the
 * rider (`ui.position-observed`) is validated the same way and accepted as `world.position`, or
 * dropped with `position-rejected`. The odometer comes from
 * the physics' batches of the running ride; between rides every ride's start, 0 m, counts.
 */
export default definePlugin({
  start(ctx) {
    const lastRevisions = new Map<string, number>();
    let accepted = 0;
    let session: string | undefined;
    let worldKey: string | undefined;
    let odometer = 0;
    let jump = 0;

    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'idle' || payload.state === 'finished') {
        session = undefined;
        worldKey = undefined;
        odometer = 0;
        jump = 0;
        lastRevisions.clear();
        return;
      }
      const nextWorld = payload.world
        ? `${payload.world.landscape}/${payload.world.route ?? ''}`
        : '';
      const landing = payload.world?.road?.jump;
      if (session !== payload.sessionId || worldKey !== nextWorld || !landing) jump = 0;
      if (landing && landing.count !== jump) {
        jump = landing.count;
        lastRevisions.clear();
        ctx.inputs.accept(worldTerrainPreviewEvent, {
          revision: ++accepted,
          originDistance: landing.odometer,
          spacing: 1,
          samples: landing.gradients.map((gradient) => ({ gradient })),
        });
      }
      if (payload.sessionId !== session) {
        session = payload.sessionId;
        worldKey = nextWorld;
        odometer = 0;
        lastRevisions.clear();
      } else if (nextWorld !== worldKey) {
        worldKey = nextWorld;
        lastRevisions.clear();
      }
    });

    // The numbering goes on after every window the layer has, the recorded ones a continued ride
    // re-injects included: its journal does not hold the windows of earlier rides in the run.
    ctx.events.subscribe(worldTerrainPreviewEvent, ({ payload }) => {
      accepted = Math.max(accepted, payload.revision);
    });

    ctx.events.subscribe(physicsStateBatchEvent, ({ payload }) => {
      const distance = payload.samples.at(-1)?.distance;
      if (session === payload.sessionId && distance !== undefined) {
        odometer = distance;
      }
    });

    ctx.events.subscribe(uiTerrainObservedEvent, ({ payload, source }) => {
      if ((payload.jump ?? 0) !== jump) return;
      const result = validateTerrainWindow(payload, {
        odometer: session !== undefined ? odometer : 0,
        lastRevision: lastRevisions.get(source),
      });
      if (!result.valid) {
        ctx.reportDiagnostic(
          'terrain-preview-rejected',
          `Dropped terrain window ${payload.revision} from "${source}": ${result.reason}`,
          { reason: result.reason, revision: payload.revision, source },
        );
        return;
      }
      lastRevisions.set(source, payload.revision);
      accepted += 1;
      ctx.inputs.accept(worldTerrainPreviewEvent, { ...result.preview, revision: accepted });
    });

    ctx.events.subscribe(uiPositionObservedEvent, ({ payload, source }) => {
      if ((payload.jump ?? 0) !== jump) return;
      const result = validatePosition(payload, { odometer: session !== undefined ? odometer : 0 });
      if (!result.valid) {
        ctx.reportDiagnostic(
          'position-rejected',
          `Dropped the position at ${payload.distance} m from "${source}": ${result.reason}`,
          { reason: result.reason, distance: payload.distance, source },
        );
        return;
      }
      ctx.inputs.accept(worldPositionEvent, result.position);
    });
  },
});
