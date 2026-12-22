// SPDX-License-Identifier: AGPL-3.0-or-later

import { localizeNumber } from '@ridrs/ui-sdk';
import type { Messages } from './en.ts';

export const de: Messages = {
  km: (km: string) => `${localizeNumber(km, 'de')} km`,
  junction: 'Abzweig',
  straight: 'Geradeaus',
  left: 'Links',
  right: 'Rechts',
  stay: 'Auf Route bleiben',
  turnRound: (title: string) => `Umdrehen · ${title}`,
  noFilm: 'Keine Aufnahme',
  unfilmed: (m: number) => `Video wird in ${m} m fortgesetzt`,
  skip: 'Lücke überspringen',
  keepRiding: 'Weiterfahren',
  confirmSkip: 'Jetzt überspringen',
  skipWarning:
    'Straße überspringen? Die Fahrt wird kürzer. Die gesamte FIT-Datei enthält dann keine GPS- und Höhenwerte.',
  loading: 'Die Route wird geladen …',
  cannotRide: (reason: string) => `Die Route kann nicht gefahren werden: ${reason}`,
  complete: 'Route geschafft',
  road: (title: string) => `Die Straße von ${title}`,
  videoIn: (km: string) => `Video in ${km} km`,
  /** The video shown ends soon and the road comes (ADR 0157). */
  videoEnds: 'Video endet',
  terrainBy: (sources: string) => `Gelände: ${sources}`,
  roadLoading: 'Die 3D-Straße lädt…',
  roadNeedsGodot: 'Die 3D-Straße braucht Godot, das auf diesem Gerät fehlt.',
  roadFailed: (reason: string) => `Die 3D-Straße ist ausgefallen: ${reason}`,
};
