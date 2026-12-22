// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiRegistry, UiRegistryContribution, UiRegistryScreen } from '@ridrs/contracts';
import type { UiBridge, UiComponent, UiContext, UiLogger, Unsubscribe } from '@ridrs/ui-sdk';

type Entry = UiRegistryScreen | UiRegistryContribution;
export type Provider = UiRegistry['capabilities'][number];
/** What the shell mounts: a screen, a contribution or the provider of a UI capability. */
export type Mountable = Entry | Provider;

export interface Mounted {
  unmount(): void;
}

/** What a component's export is called with; returns its cleanup. */
type Start = (component: unknown, ctx: UiContext) => Unsubscribe | undefined;

export const keyOf = (entry: Entry) => `${entry.pluginId}/${entry.id}`;
export const labelOf = (entry: Mountable) =>
  'id' in entry ? keyOf(entry) : `${entry.pluginId}/${entry.capability}`;

export type Mount = (entry: Mountable, container: HTMLElement, start?: Start) => Mounted;
export type Own = (release: Unsubscribe) => Unsubscribe;
type Context = (
  entry: Mountable,
  container: HTMLElement,
  own: Own,
  live: () => boolean,
) => UiContext;

export function componentLoader(bridge: UiBridge, logger: UiLogger, context: Context) {
  const modules = new Map<string, Promise<Record<string, unknown>>>();
  const loadModule = (pluginId: string) => {
    let module = modules.get(pluginId);
    if (!module) {
      module = bridge.loadModule(pluginId);
      modules.set(pluginId, module);
    }
    return module;
  };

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
      // A component may finish asynchronous work after its screen was removed.
      if (unmounted) {
        release();
        return () => {};
      }
      owned.add(once);
      return once;
    };
    let cleanup: Unsubscribe | undefined;
    let unmounted = false;

    const ctx = context(entry, container, own, () => !unmounted);
    const fail = (reason: unknown) => {
      const message = reason instanceof Error ? reason.message : String(reason);
      logger.error(`UI component "${labelOf(entry)}" failed: ${message}`);
      bridge.reportClientError(entry.pluginId, `${labelOf(entry)}: ${message}`);
    };

    function unmount() {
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
    }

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
          unmount();
          fail(error);
        }
      },
      (error: unknown) => {
        if (!unmounted) {
          fail(error);
        }
      },
    );

    return { unmount };
  };

  function sync(next: UiRegistry) {
    const present = new Set(
      [...next.screens, ...next.contributions, ...next.capabilities].map((e) => e.pluginId),
    );
    for (const pluginId of [...modules.keys()]) {
      if (!present.has(pluginId)) {
        // A restarted plugin's module is imported again on its next appearance.
        modules.delete(pluginId);
      }
    }
  }
  return { mount: mountComponent, sync };
}
