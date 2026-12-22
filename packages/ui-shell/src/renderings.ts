// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  RidrsError,
  type UiCapabilityDefinition,
  type UiRegistry,
  type UiRegistryPlugin,
} from '@ridrs/contracts';
import type {
  UiBridge,
  UiCapabilityComponent,
  UiCapabilityHandle,
  UiLogger,
  Unsubscribe,
} from '@ridrs/ui-sdk';
import type { Mount, Mounted, Provider } from './component.ts';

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

export function capabilityRenderings(
  bridge: UiBridge,
  logger: UiLogger,
  registry: () => UiRegistry,
  listsOf: (id: string) => UiRegistryPlugin,
  mountComponent: Mount,
) {
  const renderings = new Set<Rendering>();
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
    const entry = registry().capabilities.find((c) => c.capability === rendering.capability.id);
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
    const release = own(() => {
      renderings.delete(rendering);
      rendering.listeners.clear();
      rendering.handlers.clear();
      rendering.provider?.handle.unmount();
      rendering.provider = undefined;
    });
    if (renderings.has(rendering)) syncRendering(rendering);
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

  function sync() {
    for (const rendering of [...renderings]) {
      if (renderings.has(rendering)) {
        syncRendering(rendering);
      }
    }
  }
  return { open: openRendering, sync };
}
