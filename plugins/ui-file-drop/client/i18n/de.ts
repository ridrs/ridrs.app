// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

const workouts = (n: number) => `${n} ${n === 1 ? 'Workout' : 'Workouts'}`;
const routes = (n: number) => `${n} ${n === 1 ? 'Videoroute' : 'Videorouten'}`;
const gpxRoutes = (n: number) => `${n} ${n === 1 ? 'GPX-Route' : 'GPX-Routen'}`;
const anyRoutes = (n: number) => `${n} ${n === 1 ? 'Route' : 'Routen'}`;

export const de: Messages = {
  layerLabel: 'Auf ridrs gezogene Dateien',
  reading: (name) => `${name} wird gelesen …`,
  letGoWorkouts: (n) => `${workouts(n)} zu deinen Workouts`,
  letGoRoutes: (n) => `${routes(n)} zu deinen Routen`,
  letGoGpxRoutes: (n) => `${gpxRoutes(n)} zu deinen Routen`,
  letGo: (parts) => `Loslassen fügt ${parts.join(' und ')} hinzu`,
  letGoMove: (parts) => `Loslassen verschiebt ${parts.join(' und ')}`,
  caption: 'Videorouten von Incyclist, GPX-Routen und Workouts hier ablegen',
  moveHint: (key) => `${key} gedrückt halten, um die Dateien zu verschieben statt zu kopieren`,
  moving: 'Wird verschoben …',
  moved: (n) => `${workouts(n)} zu deinen Workouts verschoben`,
  alreadyThere: 'Schon in deinen Workouts',
  adding: 'Wird hinzugefügt …',
  added: (n) => `${workouts(n)} zu deinen Workouts hinzugefügt`,
  importingRoutes: (n) =>
    `${anyRoutes(n)} ${n === 1 ? 'wird' : 'werden'} importiert: siehe Fahren › Scenic`,
  failed: (n) => `${n} konnte${n === 1 ? '' : 'n'} nicht hinzugefügt werden`,
  letGoInstall: (names) => `Loslassen, um das Plugin ${names.join(' und ')} zu installieren`,
  installed: (n) =>
    `${n === 1 ? 'Ein Plugin' : `${n} Plugins`} installiert: startet beim nächsten Start (Einstellungen › Plugins)`,
  plugin: 'Plugin',
  uses: (capabilities) => `Nutzt ${capabilities}`,
  starts: (programs) => `Startet die Programme ${programs}`,
  more: (n) => `+ ${n} weitere`,
  video: 'Video',
  gpxRoute: 'GPX-Route',
};
