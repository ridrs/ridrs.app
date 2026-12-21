// SPDX-License-Identifier: AGPL-3.0-or-later

/** The training area's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Training',
  analyse: (name: string) => `Analyse ${name}`,
  history: {
    map: 'Recorded route', expand: 'Expand map', shrink: 'Shrink map', start: 'Start', finish: 'Finish',
    title: 'Ride analysis', repeat: 'Ride again', fit: 'Export FIT',
    route: 'Route only', workout: 'Workout only', calendar: 'Calendar',
    summary: 'Only the provider summary is available for this ride.',
    loading: 'Reading recording…', failed: 'This recording could not be read.',
    error: 'Action failed. Please try again.', saved: 'FIT file saved.',
    power: 'Power', heartRate: 'Heart rate', cadence: 'Cadence', speed: 'Speed',
    duration: 'Ride time', distance: 'Distance', ascent: 'Ascent', average: 'Avg power', load: 'Load',
    averages: 'Averages', chart: 'Ride timeline', cursor: 'Time', target: 'Target', actual: 'Actual',
    intervals: 'Intervals', free: 'No recorded intervals.', empty: 'No readings',
    peaks: 'Power bests', best: 'Record', ride: 'Ride', period: 'Duration', local: 'On this device',
    pending: 'Comparing local rides…', incomplete: 'Record comparison incomplete.',
    reset: 'Full ride', recorded: 'Workout with the original power targets',
  },
  intro:
    'Open a completed ride to analyse it. Drag a workout onto a day to plan or move it, or into the bin to remove it.',
  pictureCredits: 'Photo: Munbaik Cycling Clothing, Unsplash',
  weekdays: {
    Monday: 'Monday',
    Tuesday: 'Tuesday',
    Wednesday: 'Wednesday',
    Thursday: 'Thursday',
    Friday: 'Friday',
    Saturday: 'Saturday',
    Sunday: 'Sunday',
  },
  short: (day: string) => day.slice(0, 3),
  today: 'today',
  /** The entries that are not a workout, by kind; a workout shows its name. */
  kinds: { rest: 'Rest day', note: 'Note', outdoor: 'Outdoor ride' },
  previousWeek: 'Previous week',
  nextWeek: 'Next week',
  openLarge: 'Open large calendar',
  chooseDay: (name: string) => `Choose a day for ${name}`,
  planHere: 'Plan here',
  planOn: (day: string) => `Plan on ${day}`,
  cancel: 'Cancel',
  thisWeekOnly: 'The calendar of ridrs holds this week only: another calendar can be chosen in the settings.',
  back: 'Back',
  calendar: 'Calendar',
  thisWeek: 'This week',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  thisMonth: 'This month',
  asPlanned: 'as planned',
  ridAsPlanned: (plan: string) => `Ridden as planned: ${plan}`,
  dateLocale: 'en-GB',
  exportLater: 'Export to Google, Apple and Outlook calendars comes later.',
  workouts: 'Workouts',
  zones: { 'sweet-spot': 'Sweet spot', 'vo2-max': 'VO2 max', endurance: 'Endurance', recovery: 'Recovery' } as Readonly<
    Record<string, string>
  >,
  favourite: (name: string) => `Favourite ${name}`,
  library: 'Workout library',
  planRefused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} cannot be changed from the library.`
      : `${source} could not be reached: nothing was planned.`,
  saving: 'Saving…',
  writeFailed: (source: string) => `${source} did not take the change.`,
  removeRefused: (source: string, reason: 'read-only' | 'unreachable') =>
    reason === 'read-only'
      ? `${source} cannot be changed here: nothing was removed.`
      : `${source} could not be reached: nothing was removed.`,
  dropToRemove: 'Drop here to remove',
  dropToDeleteRide: 'Drop here to delete the ride',
  dropToKeep: (name: string) => `Drop here to add “${name}” to your workouts`,
  noSteps: (name: string) => `“${name}” has no steps: only a structured workout can become one of your workouts.`,
  kindNoSteps: {
    rest: 'A rest day has no steps: only a structured workout can become one of your workouts.',
    note: 'A note has no steps: only a structured workout can become one of your workouts.',
    outdoor: 'An outdoor ride has no steps: only a structured workout can become one of your workouts.',
  },
  alreadyKept: (name: string) => `“${name}” is one of your workouts already.`,
  kept: (name: string) => `“${name}” is now one of your workouts.`,
  keepRefused: (name: string) => `“${name}” could not be added to your workouts: they cannot be changed on this device.`,
  keepFailed: (name: string) => `“${name}” could not be added to your workouts.`,
  libraryEmpty: 'Your sources have no workouts yet.',
  thisDevice: 'ridrs (this device)',
};

export type Messages = typeof en;
