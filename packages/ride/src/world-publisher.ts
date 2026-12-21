// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityState } from '@ridrs/contracts';
import { gradientAt, placeAt, type Track } from './route-track.ts';

/**
 * What a world reads of the presented physics each frame (`@ridrs/presentation`): the presented
 * distance of a ride, or nothing yet.
 */
export type ShownRide =
  | { readonly status: 'none' }
  | { readonly status: 'available'; readonly sessionId: string; readonly distance: number };

/** A world's terrain window, as the demo landscape's (world-plugins.md, "Choosing the numbers"). */
export const TERRAIN_WINDOW = Object.freeze({ windowLength: 20, spacing: 1, republishBelow: 10 });

/** m the rider moves between two positions: at most one every second up to 18 km/h. */
export const POSITION_SPACING = 5;

export interface TerrainWindow {
  readonly revision: number;
  readonly originDistance: number;
  readonly spacing: number;
  readonly samples: readonly { readonly gradient: number }[];
}

export interface ObservedPosition {
  readonly distance: number;
  readonly latitude: number;
  readonly longitude: number;
  readonly altitude: number;
}

/** The terrain of the route from the grid point at or before `distance`, `windowLength` m ahead. */
export function terrainWindow(
  track: Track,
  distance: number,
  startDistance = 0,
): Omit<TerrainWindow, 'revision'> {
  const { windowLength, spacing } = TERRAIN_WINDOW;
  const originDistance = Math.floor(distance / spacing) * spacing;
  return {
    originDistance,
    spacing,
    samples: Array.from({ length: Math.round(windowLength / spacing) + 1 }, (_, i) => ({
      gradient: gradientAt(track, Math.max(0, originDistance + i * spacing - startDistance)),
    })),
  };
}

/** Where the rider is at `distance` on the route (`startDistance` anchors a mid-ride route switch). */
export function positionAt(track: Track, distance: number, startDistance = 0): ObservedPosition {
  const place = placeAt(track, Math.max(0, distance - startDistance));
  return {
    distance,
    latitude: place.latitude,
    longitude: place.longitude,
    altitude: place.elevation,
  };
}

/**
 * What a world on a route's track tells the host (world-plugins.md; the video world and the route
 * world): the terrain window from 0 m as soon as the route is there, then a window from the presented position of the running ride whenever less
 * than `republishBelow` m of the last one are left ahead, and a position with the ride's first
 * state and then every `POSITION_SPACING` m. Positions lie at the presented distance, at or
 * behind the rider. At standstill nothing goes out.
 */
export class WorldPublisher {
  private revision = 0;
  private window: TerrainWindow | undefined;
  private positioned: number | undefined;
  private ride: string | undefined;
  private startDistance = 0;

  constructor(
    private readonly track: Track,
    private readonly publish: {
      readonly terrain: (window: TerrainWindow) => void;
      readonly position: (position: ObservedPosition) => void;
    },
  ) {}

  mount(startDistance = 0, odometer = Math.max(0, startDistance)): void {
    this.startDistance = startDistance;
    this.positioned = undefined;
    this.sendTerrain(Math.max(0, odometer));
  }

  rideState(state: ActivityState): void {
    this.ride = state.state === 'running' ? state.sessionId : undefined;
  }

  frame(shown: ShownRide): void {
    if (this.ride === undefined || shown.status !== 'available' || shown.sessionId !== this.ride) {
      return;
    }
    const { distance } = shown;
    const window = this.window;
    const behind = window ? distance < window.originDistance : true;
    const left = window
      ? window.originDistance + (window.samples.length - 1) * window.spacing - distance
      : Number.NEGATIVE_INFINITY;
    if (behind || left < TERRAIN_WINDOW.republishBelow) {
      this.sendTerrain(distance);
    }
    if (this.positioned === undefined || Math.abs(distance - this.positioned) >= POSITION_SPACING) {
      this.sendPosition(distance);
    }
  }

  private sendTerrain(distance: number): void {
    this.revision += 1;
    this.window = {
      revision: this.revision,
      ...terrainWindow(this.track, distance, this.startDistance),
    };
    this.publish.terrain(this.window);
  }

  private sendPosition(distance: number): void {
    this.positioned = distance;
    this.publish.position(positionAt(this.track, distance, this.startDistance));
  }
}
