// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiRegistry } from '@ridrs/contracts';
import type { UiLogger, Unsubscribe } from '@ridrs/ui-sdk';
import { keyOf, type Mount, type Mounted } from './component.ts';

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

export function contributionSlots(
  document: Document,
  logger: UiLogger,
  registry: () => UiRegistry,
  mountComponent: Mount,
) {
  const slots = new Set<Slot>();
  const syncSlot = (slot: Slot) => {
    const wanted = registry().contributions.filter(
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
    const other = only && registry().contributions.find((c) => keyOf(c) === only);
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

  function sync() {
    for (const slot of [...slots]) {
      if (slots.has(slot)) {
        syncSlot(slot);
      }
    }
  }
  return { open: openSlot, sync };
}
