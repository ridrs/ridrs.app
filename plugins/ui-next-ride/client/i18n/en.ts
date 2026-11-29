// SPDX-License-Identifier: AGPL-3.0-or-later

/** The next ride's texts in English (ADR 0072): the shape of every language. */
export const en = {
  nextRide: 'Next ride',
  start: 'Start next ride',
  removeWorkout: 'Remove workout',
  removeRoute: 'Remove route',
  takePlanned: 'Take planned workout',
  noWorkoutPlanned: 'No workout planned',
  todayDone: "Today's workout done",
  nextPlanned: 'Next planned',
  plannedToday: (name: string) => `Planned for today: ${name}`,
  plannedMissed: (day: string, name: string) => `Planned for ${day}, missed: ${name}`,
  fromPlan: (source: string) => `Planned · ${source}`,
  fromPlanMissed: (source: string) => `Missed · ${source}`,
  chosenByYou: 'Chosen by you',
  dropRoute: 'Drag a route here from below',
  offline: 'Offline',
  gone: 'No longer available',
  dragToBin: 'Drag onto the trash to take it out',
  load: (load: number) => `Load ${load}`,
  kilometres: (km: string) => `${km} km`,
  numberLocale: 'en-GB',
  dateLocale: 'en-GB',
  today: 'Today',
  tomorrow: 'Tomorrow',
};

export type Messages = typeof en;
