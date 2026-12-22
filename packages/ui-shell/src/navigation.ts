// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiRegistry, UiRegistryScreen } from '@ridrs/contracts';
import type { OutletOptions, UiContext, UiLogger, Unsubscribe } from '@ridrs/ui-sdk';
import { labelOf, type Mount, type Mountable, type Mounted } from './component.ts';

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

/** The same screen of the same plugin, whichever registry revision it comes from. */
const sameScreen = (a: UiRegistryScreen | undefined, b: UiRegistryScreen | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.pluginId === b.pluginId &&
    a.id === b.id &&
    a.export === b.export);

export function screenNavigation(
  root: HTMLElement,
  logger: UiLogger,
  initialScreen: string,
  registry: () => UiRegistry,
  mountComponent: Mount,
) {
  const document = root.ownerDocument;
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
    registry().screens.find((s) => s.id === initialScreen) ??
    [...registry().screens].sort((a, b) => a.id.localeCompare(b.id))[0];

  function navigate(path: string, identifiers?: Readonly<Record<string, string>>): void {
    if (disposed || shownScreen()?.id === path) {
      return;
    }
    const screen = registry().screens.find((s) => s.id === path);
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

  function watch(entry: Mountable, handler: Parameters<UiContext['onNavigated']>[0]) {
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
    return () => navigated.delete(entryHandler);
  }
  function sync(next: UiRegistry) {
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
  }
  return {
    navigate,
    leave,
    watch,
    openOutlet,
    sync,
    start: () => show(defaultScreen()),
    dispose() {
      disposed = true;
      show(undefined);
    },
  };
}
