// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './en.ts';

export const de: Messages = {
  nextRide: 'Nächste Fahrt',
  start: 'Nächste Fahrt starten',
  removeWorkout: 'Workout herausnehmen',
  removeRoute: 'Strecke herausnehmen',
  takePlanned: 'Geplantes nehmen',
  noWorkoutPlanned: 'Kein Workout geplant',
  todayDone: 'Heutiges Workout erledigt',
  nextPlanned: 'Nächstes geplant',
  plannedToday: (name: string) => `Heute geplant: ${name}`,
  plannedMissed: (day: string, name: string) => `Geplant für ${day}, verpasst: ${name}`,
  fromPlan: (source: string) => `Geplant · ${source}`,
  fromPlanMissed: (source: string) => `Verpasst · ${source}`,
  chosenByYou: 'Von dir gewählt',
  dropRoute: 'Strecke von unten hierher ziehen',
  offline: 'Offline',
  gone: 'Nicht mehr vorhanden',
  dragToBin: 'Auf den Papierkorb ziehen, um es herauszunehmen',
  load: (load: number) => `Last ${load}`,
  kilometres: (km: string) => `${km} km`,
  numberLocale: 'de-DE',
  dateLocale: 'de-DE',
  today: 'Heute',
  tomorrow: 'Morgen',
};
