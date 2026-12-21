// SPDX-License-Identifier: AGPL-3.0-or-later

export type { Map as MapInstance } from 'maplibre-gl';

/**
 * OpenFreeMap's dark blue style (ADR 0097), in the colours of the ride cards: free, no key, from
 * OpenStreetMap through OpenMapTiles.
 */
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/fiord';
/** What the style asks to be shown with the map. */
export const MAP_ATTRIBUTION = 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap';
/** Whether this page can draw a WebGL map at all; the headless scenarios cannot. */
export function canDrawMap(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** The native page needs a worker URL from the bundler (ADR 0097). */
export async function loadMapLibre() {
  const [library, worker] = await Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
  ]);
  library.setWorkerUrl(worker.default);
  return library;
}
