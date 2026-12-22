// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  ROAD_WINDOW_EVENTS,
  ROAD_WINDOW_LABEL,
  type RoadWindowStatus,
  roadWindowCloseService,
  roadWindowOpenService,
  roadWindowState,
  roadWindowTimetableService,
} from '@ridrs/contracts';
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

/** The one key of the app state `world.road-window`. */
const KEY = 'window';

/** What one instance of the plugin keeps between its calls. */
interface Held {
  route?: { title: string; route: string; terrain?: string };
  shown?: WebviewWindow;
  unlisten: UnlistenFn[];
  pending: Promise<void>;
}

const held = new WeakMap<object, Held>();
const heldBy = (ctx: object): Held => {
  let state = held.get(ctx);
  if (!state) {
    state = { unlisten: [], pending: Promise.resolve() };
    held.set(ctx, state);
  }
  return state;
};

/**
 * `world.road-window` in the native app on the desktop (ADR 0162): a second Tauri window,
 * `road.html`, that draws the route's road in 3D with its own frames. It gets the route once and
 * the rider's distance over the display's time with every timetable, as Tauri events. It opens
 * without taking the focus, so G in the main window closes it again; G in it asks for the same.
 */
export default definePlugin({
  start(ctx) {
    const state = heldBy(ctx);
    const report = (status: RoadWindowStatus) => {
      if (!ctx.signal.aborted) ctx.state.set(roadWindowState, KEY, status);
    };

    // A close during creation must wait for the actual window. A later open
    // must not reuse the previous route while it is closing.
    const change = (command: () => Promise<void>) => {
      const next = state.pending.then(command);
      state.pending = next.catch(() => undefined);
      return next;
    };
    const close = async () => {
      await closeWindow(state);
      report({ status: 'closed' });
    };
    ctx.services.provide(roadWindowOpenService, async (request) => {
      await change(async () => {
        if (ctx.signal.aborted) return;
        state.route = request;
        // Listened to from the first G on, so a start without Tauri's events costs nothing.
        if (state.unlisten.length === 0) {
          state.unlisten = await Promise.all([
            // The window's page asks for the route once it listens, also after a reload.
            listen(ROAD_WINDOW_EVENTS.ready, () => {
              if (state.route)
                void emitTo(ROAD_WINDOW_LABEL, ROAD_WINDOW_EVENTS.route, state.route);
            }),
            // G in the road window: closed as by G in the main window.
            listen(ROAD_WINDOW_EVENTS.close, () => {
              void change(close);
            }),
          ]);
        }
        const existing = state.shown ?? (await WebviewWindow.getByLabel(ROAD_WINDOW_LABEL));
        if (existing) {
          await emitTo(ROAD_WINDOW_LABEL, ROAD_WINDOW_EVENTS.route, request);
          state.shown = existing;
          report({ status: 'open' });
          return;
        }
        const window = new WebviewWindow(ROAD_WINDOW_LABEL, {
          url: 'road.html',
          title: `ridrs – ${request.title}`,
          width: 960,
          height: 540,
          minWidth: 320,
          minHeight: 180,
          focus: false,
          backgroundColor: '#101418',
          theme: 'dark',
        });
        try {
          await new Promise<void>((resolve, reject) => {
            void window.once('tauri://created', () => resolve());
            void window.once<string>('tauri://error', ({ payload }) =>
              reject(new Error(String(payload))),
            );
          });
        } catch (error) {
          // A system without a second window (Android): G is not offered again in this run.
          report({ status: 'unavailable', reason: String(error) });
          throw error;
        }
        state.shown = window;
        // Closed by the rider with the window's own button.
        void window.once('tauri://destroyed', () => {
          if (state.shown !== window) return;
          state.shown = undefined;
          report({ status: 'closed' });
        });
        report({ status: 'open' });
      });
      return {};
    });

    ctx.services.provide(roadWindowTimetableService, async (table) => {
      if (state.shown) await emitTo(ROAD_WINDOW_LABEL, ROAD_WINDOW_EVENTS.timetable, table);
      return {};
    });

    ctx.services.provide(roadWindowCloseService, async () => {
      await change(close);
      return {};
    });
    ctx.state.set(roadWindowState, KEY, { status: 'closed' });
  },
  async stop(ctx) {
    const state = heldBy(ctx);
    await state.pending;
    for (const stop of state.unlisten) stop();
    if (state.unlisten.length === 0 && !state.shown) return;
    state.unlisten = [];
    await closeWindow(state);
  },
});

async function closeWindow(state: Held): Promise<void> {
  state.route = undefined;
  const window = state.shown ?? (await WebviewWindow.getByLabel(ROAD_WINDOW_LABEL));
  state.shown = undefined;
  await window?.close();
}
