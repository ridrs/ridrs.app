// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TrainingUpload } from '@ridrs/contracts';

const joinList = (names: readonly string[], conjunction: string): string => {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${conjunction} ${names.at(-1) ?? ''}`;
};

/** The activity menu and debriefing texts in English (ADR 0072, ADR 0108, ADR 0116): the shape of every language. */
export const en = {
  menuTitle: 'Ride menu',
  menuSubtitle: 'Your ride is running. Change workout or route, check your stats, or adjust settings.',
  locale: 'en-GB',
  backToRide: 'Back to ride',
  close: 'Close',
  controls: 'Ride controls',
  summary: 'The ride so far',
  finishRide: 'Finish ride',
  workout: 'Workout',
  noWorkout: 'No workout',
  chooseWorkout: 'Choose a workout',
  workoutRunning: 'Structured workout',
  planned: 'Planned',
  library: 'Library',
  noWorkouts: 'No workout is on offer yet.',
  route: 'Route',
  freeRide: 'Free ride',
  chooseRoute: 'Choose a route',
  notDownloaded: 'Not on this device',
  /** The choice of a workout or a route, drawn as in the briefing (ADR 0130). */
  cancel: 'Cancel',
  confirm: 'Confirm',
  selected: 'Selected:',
  filter: 'Filter',
  all: 'All',
  onDevice: 'On this device',
  nothingMatches: 'Nothing matches your search.',
  selection: {
    route: { title: 'Choose a route', subtitle: 'Your ride goes on with the route you choose.', search: 'Search routes' },
    workout: {
      title: 'Choose a workout',
      subtitle: 'Your ride goes on with the workout you choose.',
      search: 'Search workouts',
    },
  },
  withoutRoute: 'Ride without a route',
  withoutWorkout: 'Ride without a training target',
  aiMark: 'AI',
  aiPictureShort: 'AI picture',
  aiExplained: 'AI: AI-generated picture, not a photo of the route',
  refusal: {
    'no-ftp':
      'This workout is set in % of your FTP, and your profile has no FTP yet. Set your FTP in your profile first.',
    'no-power-zones':
      'This workout is set in power zones, and your profile has none yet. Set your zones in your profile first.',
  },
  finished: 'Ride finished',
  power: 'Power',
  heartRate: 'Heart rate',
  elevation: 'Elevation',
  zone: (zone: number) => `Z${zone}`,
  powerDistribution: 'Power distribution',
  heartRateDistribution: 'Heart rate distribution',
  maximum: 'Max',
  average: 'Avg',
  percent: (percent: string) => `${percent} %`,
  noPowerZones: 'Set your FTP in your profile to see your power zones.',
  noPowerData: 'No power data yet.',
  noHeartRateZones: 'Set your LTHR or heart rate zones in your profile to see your heart rate zones.',
  noHeartRateData: 'No heart rate data yet. Connect a heart rate sensor to see your zones.',
  performance: 'Ride performance',
  noRideData: 'No ride data yet.',
  legendPower: 'Power (W)',
  legendHeartRate: 'Heart rate (bpm)',
  legendTarget: 'Target (W)',
  legendPowerShort: 'Power',
  legendHeartRateShort: 'HR',
  legendTargetShort: 'Target',
  stats: 'Ride stats',
  averagePower: 'Avg. power',
  normalizedPower: 'NP',
  intensityFactor: 'IF',
  trainingLoad: 'TSS',
  energy: 'Energy',
  averageCadence: 'Avg. cadence',
  distance: 'Distance',
  time: 'Time',
  km: (km: string) => `${km} km`,
  notRecorded: 'The ride could not be recorded.',
  and: (names: readonly string[]) => joinList(names, 'and'),
  or: (names: readonly string[]) => joinList(names, 'or'),
  uploading: (targets: string) => `Uploading to ${targets}…`,
  kept: 'The ride is kept on this device.',
  /** Why an upload failed at `service`, by the planner's reason. */
  failure: (service: string, reason: NonNullable<TrainingUpload['reason']>): string =>
    ({
      'not-connected': `${service} is not connected.`,
      'token-rejected': `${service} asks you to connect again.`,
      unreachable: `${service} could not be reached.`,
      rejected: `${service} did not accept the ride.`,
    })[reason],
  uploadFailed: 'The upload failed.',
  saveUploadsOne: (service: string, athlete?: string) =>
    `Save uploads the ride to ${service}${athlete ? ` as ${athlete}` : ''}.`,
  saveUploadsMany: (services: string) => `Save uploads the ride to ${services}.`,
  saveKeepsAlone: 'Save keeps the ride on this device.',
  saveKeepsConnect: (services: string) =>
    `Save keeps the ride on this device. Connect ${services} under Settings → Data & connections to upload rides.`,
  deleteQuestion: 'Are you sure?',
  deleteWarning: 'This ride will be permanently deleted.',
  yes: 'Yes',
  no: 'No',
  tryAgain: 'Try again',
  save: 'Save',
  reconnect: (service: string) => `Reconnect ${service}`,
  connect: (service: string) => `Connect ${service}`,
  withoutUpload: 'Save without upload',
  delete: 'Delete',
  devices: 'Devices',
  settings: 'Settings',
  /** The row of Devices and Settings. */
  more: 'More',
};

export type Messages = typeof en;
