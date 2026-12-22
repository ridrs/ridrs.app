// SPDX-License-Identifier: AGPL-3.0-or-later

/** The route world's texts in English (ADR 0072): the shape of every language. */
export const en = {
  km: (km: string) => `${km} km`,
  junction: 'Junction',
  straight: 'Straight on',
  left: 'Left',
  right: 'Right',
  stay: 'Stay on route',
  turnRound: (title: string) => `Turn round · ${title}`,
  noFilm: 'No footage',
  unfilmed: (m: number) => `Video resumes in ${m} m`,
  skip: 'Skip gap',
  keepRiding: 'Keep riding',
  confirmSkip: 'Skip now',
  skipWarning:
    'Skip this road? Your ride will be shorter. The whole FIT file will omit GPS and altitude.',
  loading: 'Loading the route…',
  cannotRide: (reason: string) => `The route cannot be ridden: ${reason}`,
  complete: 'Route complete',
  road: (title: string) => `The road of ${title}`,
  /** The next video along the route is `km` ahead (ADR 0155). */
  videoIn: (km: string) => `Video in ${km} km`,
  /** The video shown ends soon and the road comes (ADR 0157). */
  videoEnds: 'Video ends',
  /** The sources of the terrain around the road (ADR 0163). */
  terrainBy: (sources: string) => `Terrain: ${sources}`,
  /** Godot builds the route's scenery (ADR 0166). */
  roadLoading: 'Loading the 3D road…',
  /** The app has no Godot here: no 3D road between the videos. */
  roadNeedsGodot: 'The 3D road needs Godot, which is not on this device.',
  /** Godot could not start or stopped. */
  roadFailed: (reason: string) => `The 3D road failed: ${reason}`,
};

export type Messages = typeof en;
