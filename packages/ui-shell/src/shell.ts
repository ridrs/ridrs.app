// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type EventDefinition,
  type EventEnvelope,
  RidrsError,
  type ServiceDefinition,
  type StateDefinition,
  type StateView,
  type UiCapabilityDefinition,
  type UiCapabilityInput,
  type UiRegistry,
  type UiRegistryPlugin,
} from '@ridrs/contracts';
import { FrameClock, type FrameSource } from '@ridrs/presentation';
import type { UiBridge, UiCapabilityHandle, UiContext, UiLogger, Unsubscribe } from '@ridrs/ui-sdk';
import { componentLoader, type Mountable, type Own } from './component.ts';
import { controllerKeys } from './controller-keys.ts';
import { type FullscreenPort, fullscreenCursor } from './fullscreen-cursor.ts';
import { inputModality } from './input-modality.ts';
import { mountInteractionStyle } from './interaction-style.ts';
import { keyboardNavigation } from './keyboard.ts';
import { screenNavigation } from './navigation.ts';
import { capabilityRenderings } from './renderings.ts';
import { contributionSlots } from './slots.ts';
import { windowTitleBar } from './title-bar.ts';

export interface ShellOptions {
  readonly logger?: UiLogger;
  /** Screen shown first. The shell is an app, so this convention lives here and nowhere else. */
  readonly initialScreen?: string;
  /** Paces the render clock; requestAnimationFrame of the root's window by default. */
  readonly frameSource?: FrameSource;
  /** The platform's back button (Android's), if it has one: calls `press` on every press. */
  readonly backButton?: (press: () => void) => Unsubscribe;
  /** Host fullscreen & native cursor bridge (e.g. Tauri desktop). */
  readonly fullscreen?: FullscreenPort;
  /** Inactivity timeout before hiding the pointer cursor in fullscreen. */
  readonly cursorHideTimeoutMs?: number;
  /**
   * How high the window's title bar over the page is, in px (the Mac app's overlay title bar);
   * none by default. Screens read it as `--ridrs-title-bar`, 0 px in fullscreen.
   */
  readonly titleBar?: number;
}

/**
 * Frames at the display's refresh rate; the WebView pauses them while it is hidden. A frame is
 * on the display one refresh after the time its callback gets (the start of the rendering
 * update), whenever within that refresh the callback runs: the lead tells the frame clock how far
 * that is from now, so a frame's time is when it is seen, not when its handler happened to run.
 */
export function animationFrameSource(
  view: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame' | 'performance'>,
): FrameSource {
  /** The refresh interval (ms), from the last callbacks' times; 60 Hz until measured. */
  const intervals: number[] = [];
  let previous: number | undefined;
  const refresh = () => {
    const sorted = [...intervals].sort((a, b) => a - b);
    return sorted[sorted.length >> 1] ?? 1000 / 60;
  };
  return {
    request(callback) {
      const id = view.requestAnimationFrame((timestamp) => {
        if (previous !== undefined && timestamp > previous) {
          intervals.push(Math.min(100, timestamp - previous));
          if (intervals.length > 30) {
            intervals.shift();
          }
        }
        previous = timestamp;
        callback(Math.max(0, timestamp + refresh() - view.performance.now()));
      });
      return () => view.cancelAnimationFrame(id);
    },
  };
}

/**
 * Renders one screen of the UI registry at a time into `root` (or into the outlet of the screen in
 * `root`, which stays mounted around it, when that screen takes it over; or into its dialog over
 * the page, which stays mounted beneath it, ADR 0071), mounts contributions into
 * the slots screens and contributions open, and keeps everything in sync with registry changes.
 * Owns the one frame clock that components reach through `ctx.frames`. Knows no screen,
 * extension point or plugin by name.
 */
export function mountShell(
  root: HTMLElement,
  bridge: UiBridge,
  options: ShellOptions = {},
): Unsubscribe {
  const logger = options.logger ?? console;
  const initialScreen = options.initialScreen ?? 'main';
  const document = root.ownerDocument;
  const view = document.defaultView;
  const frameSource = options.frameSource ?? (view ? animationFrameSource(view) : undefined);
  if (!frameSource) {
    throw new Error('The shell needs a frame source: its root is in no window');
  }
  // The one render clock of the app: on the host's time axis, running only while subscribed.
  const frames = new FrameClock({
    source: frameSource,
    now: () => bridge.now(),
    onError: (error, owner) => {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`A frame handler of "${owner}" failed: ${message}`);
      if (owner) {
        bridge.reportClientError(owner, `frame handler: ${message}`);
      }
    },
  });
  // Back goes to the component that asked for it last: the innermost one still mounted.
  const backHandlers: { container: HTMLElement; handler: () => void }[] = [];
  // A page may finish mounting after the mobile menu opened over it. Its Back handler
  // must wait until the page becomes interactive again.
  const back = () =>
    (root.hasAttribute('data-mobile')
      ? backHandlers.findLast((entry) => !entry.container.closest('[inert]'))
      : backHandlers.at(-1)
    )?.handler();
  let registry = bridge.registry();
  const listsOf = (pluginId: string): UiRegistryPlugin =>
    registry.plugins.find((p) => p.pluginId === pluginId) ?? {
      pluginId,
      events: { subscribe: [], publish: [] },
      state: [],
      calls: [],
      uses: [],
    };
  const eventsOf = (pluginId: string) => listsOf(pluginId).events;

  const readRegistry = () => registry;
  const components = componentLoader(bridge, logger, context);
  const navigation = screenNavigation(root, logger, initialScreen, readRegistry, components.mount);
  const slots = contributionSlots(document, logger, readRegistry, components.mount);
  const renderings = capabilityRenderings(bridge, logger, readRegistry, listsOf, components.mount);

  function context(
    entry: Mountable,
    container: HTMLElement,
    own: Own,
    live: () => boolean,
  ): UiContext {
    return {
      pluginId: entry.pluginId,
      logger,
      events: {
        subscribe<T>(def: EventDefinition<T>, handler: (envelope: EventEnvelope<T>) => void) {
          if (!eventsOf(entry.pluginId).subscribe.includes(def.id)) {
            throw new RidrsError(
              'undeclared-event',
              `Plugin "${entry.pluginId}" did not declare "${def.id}" in ui.events.subscribe`,
              { pluginId: entry.pluginId },
            );
          }
          return own(
            bridge.subscribe(def.id, (envelope) => {
              const parsed = def.schema.safeParse(envelope.payload);
              if (!parsed.success) {
                logger.warn(`Dropped an invalid "${def.id}" payload for "${entry.pluginId}"`);
                return;
              }
              handler({ ...envelope, payload: parsed.data } as EventEnvelope<T>);
            }),
          );
        },
        publish<T>(def: EventDefinition<T>, payload: T) {
          if (!eventsOf(entry.pluginId).publish.includes(def.id)) {
            throw new RidrsError(
              'undeclared-event',
              `Plugin "${entry.pluginId}" did not declare "${def.id}" in ui.events.publish`,
              { pluginId: entry.pluginId },
            );
          }
          bridge.publish(def.id, payload);
        },
      },
      state: {
        watch<T>(topic: StateDefinition<T>, listener: (view: StateView<T>) => void) {
          if (!listsOf(entry.pluginId).state.includes(topic.id)) {
            throw new RidrsError(
              'undeclared-state',
              `Plugin "${entry.pluginId}" did not declare "${topic.id}" in ui.state`,
              { pluginId: entry.pluginId },
            );
          }
          // The client's own copy of the topic, rebuilt from the bridge's messages.
          const entries = new Map<string, T>();
          return own(
            bridge.watchState(topic.id, (update) => {
              if (update.snapshot) {
                entries.clear();
              }
              const changed = [...update.removed];
              for (const key of update.removed) {
                entries.delete(key);
              }
              for (const [key, value] of Object.entries(update.values)) {
                const parsed = topic.schema.safeParse(value);
                if (!parsed.success) {
                  logger.warn(`Dropped an invalid "${topic.id}" value for "${entry.pluginId}"`);
                  continue;
                }
                entries.set(key, parsed.data);
                changed.push(key);
              }
              listener({ entries: new Map(entries), changed });
            }),
          );
        },
      },
      call<Req, Res>(service: ServiceDefinition<Req, Res>, request: Req): Promise<Res> {
        if (!listsOf(entry.pluginId).calls.includes(service.id)) {
          return Promise.reject(
            new RidrsError(
              'undeclared-service',
              `Plugin "${entry.pluginId}" did not declare "${service.id}" in ui.calls`,
              { pluginId: entry.pluginId },
            ),
          );
        }
        return bridge.call(service.id, request) as Promise<Res>;
      },
      slot: (point, slotContainer, slotOptions) =>
        own(slots.open(point, slotContainer, slotOptions?.contribution, slotOptions?.for)),
      render: <C extends UiCapabilityDefinition>(
        capability: C,
        renderContainer: HTMLElement,
        input: UiCapabilityInput<C>,
      ) =>
        renderings.open(
          entry.pluginId,
          capability,
          renderContainer,
          input,
          own,
        ) as unknown as UiCapabilityHandle<C>,
      frames: {
        onFrame: (handler) => own(frames.onFrame(handler, entry.pluginId)),
      },
      onBack: (handler) => {
        const entryHandler = { container, handler };
        backHandlers.push(entryHandler);
        return own(() => backHandlers.splice(backHandlers.lastIndexOf(entryHandler), 1));
      },
      navigate: (path, identifiers) => {
        // Deferred so a component may navigate from inside its own render or event handler.
        queueMicrotask(() => {
          if (live()) navigation.navigate(path, identifiers);
        });
      },
      leave: () => {
        queueMicrotask(() => {
          if (live()) navigation.leave();
        });
      },
      hasScreen: (path) => registry.screens.some((s) => s.id === path),

      onNavigated: (handler) => own(navigation.watch(entry, handler)),
      // The host's one settings access of the plugin, the same object for all its components.
      get settings() {
        return bridge.settings(entry.pluginId);
      },
      outlet: (outletContainer, outletOptions) =>
        own(navigation.openOutlet(entry, outletContainer, outletOptions)),
    };
  }
  const onRegistry = (next: UiRegistry) => {
    registry = next;
    components.sync(next);
    navigation.sync(next);
    slots.sync();
    renderings.sync();
  };
  const stopListening = bridge.onRegistryChanged(onRegistry);
  const stopInteractionStyle = mountInteractionStyle(document);
  const modality = inputModality(document);
  const stopFullscreenCursor = fullscreenCursor(document, modality, {
    ...(options.fullscreen ? { port: options.fullscreen } : {}),
    ...(options.cursorHideTimeoutMs !== undefined
      ? { timeoutMs: options.cursorHideTimeoutMs }
      : {}),
  });
  const stopTitleBar = windowTitleBar(root, {
    height: options.titleBar ?? 0,
    ...(options.fullscreen ? { port: options.fullscreen } : {}),
  });
  const stopKeyboard = keyboardNavigation(root, { back });
  const stopBackButton = options.backButton?.(back);
  const stopController = controllerKeys(document, bridge);
  navigation.start();

  return () => {
    stopListening();
    stopKeyboard();
    stopBackButton?.();
    stopController();
    stopFullscreenCursor();
    stopTitleBar();
    modality.stop();
    stopInteractionStyle();
    navigation.dispose();
  };
}
