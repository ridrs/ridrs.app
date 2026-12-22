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
  type UiRegistryContribution,
  type UiRegistryPlugin,
  type UiRegistryScreen,
} from '@ridrs/contracts';
import { FrameClock, type FrameSource } from '@ridrs/presentation';
import type {
  OutletOptions,
  UiBridge,
  UiCapabilityComponent,
  UiCapabilityHandle,
  UiComponent,
  UiContext,
  UiLogger,
  Unsubscribe,
} from '@ridrs/ui-sdk';
import { controllerKeys } from './controller-keys.ts';
import { type FullscreenPort, fullscreenCursor } from './fullscreen-cursor.ts';
import { inputModality } from './input-modality.ts';
import { mountInteractionStyle } from './interaction-style.ts';
import { keyboardNavigation } from './keyboard.ts';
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

type Entry = UiRegistryScreen | UiRegistryContribution;
type Provider = UiRegistry['capabilities'][number];
/** What the shell mounts: a screen, a contribution or the provider of a UI capability. */
type Mountable = Entry | Provider;

interface Mounted {
  unmount(): void;
}

/** What a component's export is called with; returns its cleanup. */
type Start = (component: unknown, ctx: UiContext) => Unsubscribe | undefined;

/**
 * One `ctx.render` of a consumer (ADR 0083): its capability, container and last input, and the
 * provider mounted into the container while that one is started.
 */
interface Rendering {
  readonly pluginId: string;
  readonly capability: UiCapabilityDefinition;
  readonly container: HTMLElement;
  input: unknown;
  readonly handlers: Map<string, Set<(payload: unknown) => void>>;
  readonly listeners: Set<(available: boolean) => void>;
  provider?: { readonly entry: Provider; readonly handle: Mounted };
  instance?: { update(input: unknown): void; release(): void };
}

/** A slot keeps one extension point's contributions mounted in a container. */
interface Slot {
  readonly point: string;
  /** The one contribution the slot holds, by key; every contribution of the point without it. */
  readonly only?: string;
  /** Only the contributions that stand for this key (ADR 0150). */
  readonly for?: string;
  readonly container: HTMLElement;
  readonly mounted: Map<string, { readonly wrapper: HTMLElement; readonly handle: Mounted }>;
}

/** Where an outlet shows screens: its container and the ids of the screens it takes over. */
interface Place {
  readonly container: HTMLElement;
  readonly screens: ReadonlySet<string>;
}

/** A screen mounted into a place. */
interface Placed {
  readonly screen: UiRegistryScreen;
  readonly container: HTMLElement;
  readonly wrapper: HTMLElement;
  readonly handle: Mounted;
}

const keyOf = (entry: Entry) => `${entry.pluginId}/${entry.id}`;
const labelOf = (entry: Mountable) =>
  'id' in entry ? keyOf(entry) : `${entry.pluginId}/${entry.capability}`;

/** The same screen of the same plugin, whichever registry revision it comes from. */
const sameScreen = (a: UiRegistryScreen | undefined, b: UiRegistryScreen | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.pluginId === b.pluginId &&
    a.id === b.id &&
    a.export === b.export);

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
  const modules = new Map<string, Promise<Record<string, unknown>>>();
  const slots = new Set<Slot>();
  const renderings = new Set<Rendering>();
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
  /** The screen in `root`: the shown screen, or the screen around the shown one. */
  let active: { readonly screen: UiRegistryScreen; readonly handle: Mounted } | undefined;
  /** The shown screen while it is in the outlet of `active`. */
  let wanted: UiRegistryScreen | undefined;
  /** The shown screen while it is in the dialog of `active`, over the page. */
  let over: UiRegistryScreen | undefined;
  let outlet: (Place & { readonly dialog?: Place }) | undefined;
  let framed: Placed | undefined;
  let overlaid: Placed | undefined;
  const navigated = new Set<(screen: string, page: string) => void>();
  let params: Readonly<Record<string, string>> | undefined;
  let announced: { readonly screen: string; readonly page: string } | undefined;
  let disposed = false;
  /** The page: the screen beneath a dialog, or the shown screen. */
  const pageScreen = () => wanted ?? active?.screen;
  const shownScreen = () => over ?? pageScreen();

  const loadModule = (pluginId: string) => {
    let module = modules.get(pluginId);
    if (!module) {
      module = bridge.loadModule(pluginId);
      modules.set(pluginId, module);
    }
    return module;
  };

  const listsOf = (pluginId: string): UiRegistryPlugin =>
    registry.plugins.find((p) => p.pluginId === pluginId) ?? {
      pluginId,
      events: { subscribe: [], publish: [] },
      state: [],
      calls: [],
      uses: [],
    };
  const eventsOf = (pluginId: string) => listsOf(pluginId).events;

  /** Mounts one component; everything it obtains through its context is released on unmount. */
  const mountComponent = (
    entry: Mountable,
    container: HTMLElement,
    start: Start = (component, ctx) => (component as UiComponent)(container, ctx) ?? undefined,
  ): Mounted => {
    const owned = new Set<Unsubscribe>();
    const own = (release: Unsubscribe): Unsubscribe => {
      const once = () => {
        if (owned.delete(once)) {
          release();
        }
      };
      owned.add(once);
      return once;
    };
    let cleanup: Unsubscribe | undefined;
    let unmounted = false;

    const ctx: UiContext = {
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
        own(openSlot(point, slotContainer, slotOptions?.contribution, slotOptions?.for)),
      render: <C extends UiCapabilityDefinition>(
        capability: C,
        renderContainer: HTMLElement,
        input: UiCapabilityInput<C>,
      ) =>
        openRendering(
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
        queueMicrotask(() => navigate(path, identifiers));
      },
      leave: () => {
        queueMicrotask(leave);
      },
      hasScreen: (path) => registry.screens.some((s) => s.id === path),
      onNavigated: (handler) => {
        const entryHandler = (screen: string, page: string) => {
          if (params && 'id' in entry && sameScreen(entry, shownScreen())) {
            handler(screen, page, params);
          } else {
            handler(screen, page);
          }
        };
        navigated.add(entryHandler);
        const shown = shownScreen();
        const page = pageScreen();
        if (shown && page) {
          entryHandler(shown.id, page.id);
        }
        return own(() => navigated.delete(entryHandler));
      },
      // The host's one settings access of the plugin, the same object for all its components.
      get settings() {
        return bridge.settings(entry.pluginId);
      },
      outlet: (outletContainer, outletOptions) =>
        own(openOutlet(entry, outletContainer, outletOptions)),
    };

    const fail = (reason: unknown) => {
      const message = reason instanceof Error ? reason.message : String(reason);
      logger.error(`UI component "${labelOf(entry)}" failed: ${message}`);
      bridge.reportClientError(entry.pluginId, `${labelOf(entry)}: ${message}`);
    };

    loadModule(entry.pluginId).then(
      (module) => {
        if (unmounted) {
          return;
        }
        const component = module[entry.export];
        if (typeof component !== 'function') {
          fail(new Error(`The client module does not export a component "${entry.export}"`));
          return;
        }
        try {
          cleanup = start(component, ctx);
        } catch (error) {
          for (const release of [...owned]) {
            release();
          }
          fail(error);
        }
      },
      (error: unknown) => {
        if (!unmounted) {
          fail(error);
        }
      },
    );

    return {
      unmount() {
        if (unmounted) {
          return;
        }
        unmounted = true;
        for (const release of [...owned]) {
          release();
        }
        // Its own teardown runs after a microtask: a component is often unmounted from inside
        // another one's render or teardown (a React root releasing a slot in an effect's cleanup),
        // where a React root of its own could not unmount at once and would find its nodes gone
        // later. What it obtained through its context is released above, at once.
        queueMicrotask(() => {
          try {
            cleanup?.();
          } catch (error) {
            logger.error(`UI component "${labelOf(entry)}" failed to clean up: ${String(error)}`);
          }
          container.replaceChildren();
        });
      },
    };
  };

  const syncSlot = (slot: Slot) => {
    const wanted = registry.contributions.filter(
      (c) =>
        c.extensionPoint === slot.point &&
        (slot.only === undefined || keyOf(c) === slot.only) &&
        (slot.for === undefined || c.for === slot.for),
    );
    const wantedKeys = new Set(wanted.map(keyOf));
    for (const [key, { wrapper, handle }] of [...slot.mounted]) {
      if (!wantedKeys.has(key)) {
        slot.mounted.delete(key);
        handle.unmount();
        wrapper.remove();
      }
    }
    for (const contribution of wanted) {
      const key = keyOf(contribution);
      let mounted = slot.mounted.get(key);
      if (!mounted) {
        const wrapper = document.createElement('div');
        wrapper.dataset.contribution = key;
        mounted = { wrapper, handle: mountComponent(contribution, wrapper) };
        slot.mounted.set(key, mounted);
      }
      // Re-appending moves existing nodes into registry order without remounting them.
      slot.container.appendChild(mounted.wrapper);
    }
  };

  const openSlot = (
    point: string,
    container: HTMLElement,
    only?: string,
    key?: string,
  ): Unsubscribe => {
    const other = only && registry.contributions.find((c) => keyOf(c) === only);
    if (other && other.extensionPoint !== point) {
      logger.warn(`"${only}" contributes to "${other.extensionPoint}", not to "${point}"`);
    }
    const slot: Slot = {
      point,
      container,
      only,
      ...(key === undefined ? {} : { for: key }),
      mounted: new Map(),
    };
    slots.add(slot);
    syncSlot(slot);
    return () => {
      slots.delete(slot);
      for (const { wrapper, handle } of slot.mounted.values()) {
        handle.unmount();
        wrapper.remove();
      }
      slot.mounted.clear();
    };
  };

  /**
   * Mounts the capability's provider into the rendering's container, which it empties first: once
   * its module is there, so after the teardown of the provider before it.
   */
  const mountProvider = (rendering: Rendering, entry: Provider) => {
    const handle = mountComponent(entry, rendering.container, (component, ctx) => {
      rendering.container.replaceChildren();
      let live = true;
      const emit = (event: string, payload: unknown) => {
        if (live) {
          deliver(rendering, entry.pluginId, event, payload);
        }
      };
      const instance = (component as UiCapabilityComponent<UiCapabilityDefinition>)(
        rendering.container,
        ctx,
        rendering.input,
        emit as Parameters<UiCapabilityComponent<UiCapabilityDefinition>>[3],
      );
      rendering.instance = instance;
      return () => {
        live = false;
        if (rendering.instance === instance) {
          rendering.instance = undefined;
        }
        instance.release();
      };
    });
    rendering.provider = { entry, handle };
  };

  /** Checks an output event of the provider and hands it to the consumer's handlers. */
  const deliver = (rendering: Rendering, providerId: string, event: string, payload: unknown) => {
    const schema = (rendering.capability.output as Record<string, UiCapabilityDefinition['input']>)[
      event
    ];
    if (!schema) {
      throw new RidrsError(
        'undeclared-event',
        `UI capability "${rendering.capability.id}" has no output event "${event}"`,
        { pluginId: providerId },
      );
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new RidrsError(
        'invalid-event-payload',
        `Invalid "${event}" output of "${rendering.capability.id}": ${parsed.error.message}`,
        { pluginId: providerId },
      );
    }
    for (const handler of [...(rendering.handlers.get(event) ?? [])]) {
      try {
        handler(parsed.data);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error(`A "${event}" handler of "${rendering.pluginId}" failed: ${message}`);
        bridge.reportClientError(rendering.pluginId, `"${event}" handler: ${message}`);
      }
    }
  };

  /** Mounts, swaps or releases the provider as the registry says; tells the consumer of changes. */
  const syncRendering = (rendering: Rendering) => {
    const entry = registry.capabilities.find((c) => c.capability === rendering.capability.id);
    const current = rendering.provider?.entry;
    if (
      current &&
      entry &&
      current.pluginId === entry.pluginId &&
      current.export === entry.export
    ) {
      return;
    }
    const was = rendering.provider !== undefined;
    rendering.provider?.handle.unmount();
    rendering.provider = undefined;
    if (entry) {
      mountProvider(rendering, entry);
    }
    if (was !== (entry !== undefined)) {
      // After the provider's teardown, which empties the container: the consumer may fill it.
      queueMicrotask(() => {
        for (const listener of [...rendering.listeners]) {
          listener(entry !== undefined);
        }
      });
    }
  };

  const openRendering = (
    pluginId: string,
    capability: UiCapabilityDefinition,
    container: HTMLElement,
    input: unknown,
    own: (release: Unsubscribe) => Unsubscribe,
  ): UiCapabilityHandle<UiCapabilityDefinition> => {
    if (!listsOf(pluginId).uses.includes(capability.id)) {
      throw new RidrsError(
        'undeclared-capability',
        `Plugin "${pluginId}" did not declare "${capability.id}" in ui.uses`,
        { pluginId },
      );
    }
    const parse = (value: unknown) => {
      const parsed = capability.input.safeParse(value);
      if (!parsed.success) {
        throw new RidrsError(
          'invalid-request',
          `Invalid input of "${capability.id}" from "${pluginId}": ${parsed.error.message}`,
          { pluginId },
        );
      }
      return parsed.data;
    };
    const rendering: Rendering = {
      pluginId,
      capability,
      container,
      input: parse(input),
      handlers: new Map(),
      listeners: new Set(),
    };
    renderings.add(rendering);
    syncRendering(rendering);
    const release = own(() => {
      renderings.delete(rendering);
      rendering.listeners.clear();
      rendering.handlers.clear();
      rendering.provider?.handle.unmount();
      rendering.provider = undefined;
    });
    return {
      get available() {
        return rendering.provider !== undefined;
      },
      onAvailability(listener) {
        rendering.listeners.add(listener);
        listener(rendering.provider !== undefined);
        return () => {
          rendering.listeners.delete(listener);
        };
      },
      update(next) {
        const parsed = parse(next);
        if (!renderings.has(rendering)) {
          return;
        }
        rendering.input = parsed;
        try {
          rendering.instance?.update(parsed);
        } catch (error) {
          const providerId = rendering.provider?.entry.pluginId ?? pluginId;
          const message = error instanceof Error ? error.message : String(error);
          logger.error(`UI capability "${capability.id}" failed to update: ${message}`);
          bridge.reportClientError(providerId, `${capability.id}: update: ${message}`);
        }
      },
      on(event, handler) {
        if (!Object.hasOwn(capability.output, event)) {
          throw new RidrsError(
            'undeclared-event',
            `UI capability "${capability.id}" has no output event "${event}"`,
            { pluginId },
          );
        }
        let handlers = rendering.handlers.get(event);
        if (!handlers) {
          handlers = new Set();
          rendering.handlers.set(event, handlers);
        }
        const entryHandler = (payload: unknown) => handler(payload as never);
        handlers.add(entryHandler);
        return () => {
          handlers.delete(entryHandler);
        };
      },
      release,
    };
  };

  /** Keeps `screen` mounted in `place`; unmounts what is there when either is gone or changed. */
  const placeScreen = (
    placed: Placed | undefined,
    screen: UiRegistryScreen | undefined,
    place: Place | undefined,
  ): Placed | undefined => {
    const fits = screen !== undefined && place?.screens.has(screen.id) === true;
    if (
      placed &&
      (!fits || !sameScreen(placed.screen, screen) || placed.container !== place?.container)
    ) {
      placed.handle.unmount();
      placed.wrapper.remove();
    } else if (placed) {
      return placed;
    }
    if (!screen || !place || !fits) {
      return undefined;
    }
    const wrapper = document.createElement('div');
    wrapper.dataset.screen = screen.id;
    place.container.appendChild(wrapper);
    return { screen, container: place.container, wrapper, handle: mountComponent(screen, wrapper) };
  };

  /** Mounts the wanted screen into the outlet and the one over the page into its dialog. */
  const syncFramed = () => {
    framed = placeScreen(framed, wanted, outlet);
    overlaid = placeScreen(overlaid, over, outlet?.dialog);
  };

  const openOutlet = (
    entry: Mountable,
    container: HTMLElement,
    { screens, dialog }: OutletOptions,
  ): Unsubscribe => {
    if (entry !== active?.screen) {
      logger.warn(`"${labelOf(entry)}" is not the screen in the root; its outlet stays empty`);
      return () => {};
    }
    const opened = {
      container,
      screens: new Set(screens),
      dialog: dialog && { container: dialog.container, screens: new Set(dialog.screens) },
    };
    outlet = opened;
    syncFramed();
    return () => {
      if (outlet === opened) {
        outlet = undefined;
        syncFramed();
      }
    };
  };

  const announce = () => {
    const screen = shownScreen()?.id;
    const page = pageScreen()?.id;
    if (
      screen !== undefined &&
      page !== undefined &&
      (screen !== announced?.screen || page !== announced.page)
    ) {
      announced = { screen, page };
      for (const handler of [...navigated]) {
        handler(screen, page);
      }
    }
  };

  const mountRoot = (screen: UiRegistryScreen | undefined) => {
    active?.handle.unmount();
    root.replaceChildren();
    active = undefined;
    if (screen) {
      const wrapper = document.createElement('div');
      wrapper.dataset.screen = screen.id;
      root.appendChild(wrapper);
      active = { screen, handle: mountComponent(screen, wrapper) };
    }
  };

  /**
   * Shows a screen: in the dialog of the screen in the root over the page, or in its outlet, when
   * that one took it over, otherwise in the root. The screen in the root stays mounted when it is
   * shown again.
   */
  const show = (screen: UiRegistryScreen | undefined) => {
    const inRoot = sameScreen(active?.screen, screen);
    over = screen && !inRoot && outlet?.dialog?.screens.has(screen.id) ? screen : undefined;
    if (over) {
      // The page stays as it is beneath the dialog.
    } else if (screen && !inRoot && outlet?.screens.has(screen.id)) {
      wanted = screen;
    } else {
      wanted = undefined;
      if (!inRoot) {
        mountRoot(screen);
      }
    }
    syncFramed();
    announce();
  };

  const defaultScreen = () =>
    registry.screens.find((s) => s.id === initialScreen) ??
    [...registry.screens].sort((a, b) => a.id.localeCompare(b.id))[0];

  function navigate(path: string, identifiers?: Readonly<Record<string, string>>): void {
    if (disposed || shownScreen()?.id === path) {
      return;
    }
    const screen = registry.screens.find((s) => s.id === path);
    if (!screen) {
      logger.warn(`Unknown screen "${path}"; staying on the current screen`);
      return;
    }
    params = identifiers && Object.freeze({ ...identifiers });
    show(screen);
  }

  /** Closes the dialog over the page, or goes to the first screen from any other screen. */
  function leave(): void {
    if (disposed) {
      return;
    }
    if (over) {
      params = undefined;
      over = undefined;
      syncFramed();
      announce();
      return;
    }
    navigate(initialScreen);
  }

  const onRegistry = (next: UiRegistry) => {
    registry = next;
    const present = new Set(
      [...next.screens, ...next.contributions, ...next.capabilities].map((e) => e.pluginId),
    );
    for (const pluginId of [...modules.keys()]) {
      if (!present.has(pluginId)) {
        // A restarted plugin's module is imported again on its next appearance.
        modules.delete(pluginId);
      }
    }
    // Keeps what is unchanged mounted. A restarted screen around the outlet gets the screen in it
    // back once it opens its outlet again; without it, that screen is shown on its own.
    const around = active && next.screens.find((s) => s.id === active?.screen.id);
    const inside = wanted && next.screens.find((s) => s.id === wanted?.id);
    const overInside = over && next.screens.find((s) => s.id === over?.id);
    if (around && (wanted || over)) {
      if (!sameScreen(around, active?.screen)) {
        mountRoot(around);
      }
      wanted = inside;
      over = overInside;
      syncFramed();
      announce();
    } else {
      const shown = shownScreen();
      const current = next.screens.find((s) => s.id === shown?.id);
      if (!around) {
        wanted = undefined;
        over = undefined;
        mountRoot(undefined);
      }
      if (!current) params = undefined;
      show(current ?? defaultScreen());
    }
    for (const slot of [...slots]) {
      if (slots.has(slot)) {
        syncSlot(slot);
      }
    }
    for (const rendering of [...renderings]) {
      if (renderings.has(rendering)) {
        syncRendering(rendering);
      }
    }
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
  show(defaultScreen());

  return () => {
    disposed = true;
    stopListening();
    stopKeyboard();
    stopBackButton?.();
    stopController();
    stopFullscreenCursor();
    stopTitleBar();
    modality.stop();
    stopInteractionStyle();
    show(undefined);
  };
}
