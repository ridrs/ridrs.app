// SPDX-License-Identifier: AGPL-3.0-or-later

/** The garage's texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Garage',
  intro: 'Weight, gears and shifting: the details that make the bike yours.',
  pictureCredits: 'Photo: Valentin Zickner, Unsplash',
  riding: 'A ride is under way: changes apply from the next ride.',
  bicycle: 'Bicycle',
  name: 'Name',
  weight: 'Weight',
  lowerWeight: 'Lower the weight',
  raiseWeight: 'Raise the weight',
  drivetrain: 'Drivetrain',
  chainrings: (teeth: string) => `Chainrings: ${teeth}`,
  cassette: (teeth: string) => `Cassette: ${teeth}`,
  shiftingMode: 'Shifting mode',
  edit: 'Edit',
  editDrivetrain: 'Edit the drivetrain',
  chainringLine: (teeth: string) => `Chainring: ${teeth}`,
  cogLine: (teeth: string) => `Cog: ${teeth}`,
  editor: 'Drivetrain editor',
  backToGarage: 'Back to the garage',
  groupsetSection: 'Make and groupset',
  gearsSection: 'Gears',
  reset: 'Reset to default',
  cancel: 'Cancel',
  save: 'Save changes',
  make: 'Make',
  groupset: 'Groupset',
  chainringOptions: 'Chainrings',
  cassetteOptions: 'Cassette',
  singleSpeed: 'Single-speed',
  chainring: 'Chainring',
  cog: 'Cog',
  lowerChainring: 'Lower the chainring',
  raiseChainring: 'Raise the chainring',
  lowerCog: 'Lower the cog',
  raiseCog: 'Raise the cog',
  manual: {
    paddles:
      'The right paddle shifts the rear harder, the left one easier; both together switch the chainring.',
    paddlesOneRing: 'The right paddle shifts harder, the left one easier.',
    oneRing: 'Both shifters shift the rear.',
  },
  modes: {
    manual: {
      label: 'Manual',
      about: 'The left shifter moves the front derailleur, the right one the rear.',
    },
    'semi-synchro': {
      label: 'Semi-synchro',
      about: 'You shift the front; the rear shifts two sprockets the other way by itself.',
    },
    'full-synchro': {
      label: 'Full synchro',
      about:
        'You shift with the right shifter only; the front switches by itself at the shift points.',
    },
    compensating: {
      label: 'Compensating',
      about: 'Both paddles switch the chainring; the rear shifts the other way by itself.',
    },
    sequential: {
      label: 'Sequential',
      about: 'The paddles run through the gears; the chainring switches by itself.',
    },
  },
  suitability: {
    heading: 'Setup suitability',
    missing: (missing: readonly ('ftp' | 'weight')[]): string =>
      missing.length > 1
        ? 'Add your FTP and weight in Me to rate climbing.'
        : missing[0] === 'ftp'
          ? 'Add your FTP in Me to rate climbing.'
          : 'Add your weight in Me to rate climbing.',
    climbing: {
      heading: 'Climbing',
      ends: ['Moderate', 'Steep'] as readonly [string, string],
      detail: (rpm: string, wkg: string) =>
        `Steepest gradient at your FTP and ${rpm} rpm, ${wkg} W/kg.`,
      bands: {
        low: 'Suited to moderate climbs; on steep ramps your cadence drops below 70 rpm.',
        middle: 'Comfortable on most climbs; only the steepest ramps slow your cadence.',
        high: 'Easy enough for steep climbs at a steady cadence.',
      },
    },
    topSpeed: {
      heading: 'Top speed',
      ends: ['Low', 'High'] as readonly [string, string],
      detail: (rpm: string, gear: string) =>
        `At ${rpm} rpm in ${gear}: gearing, not a speed you are sure to reach.`,
      bands: {
        low: 'A low top gear: you spin out early on descents and in sprints.',
        middle: 'Enough top gear for fast group riding and most descents.',
        high: 'A high top gear for fast descents and sprints.',
      },
    },
    range: {
      heading: 'Gear range',
      ends: ['Narrow', 'Wide'] as readonly [string, string],
      detail: (easiest: string, hardest: string) => `${easiest} to ${hardest}.`,
      single: 'One gear: no range to choose from.',
      bands: {
        low: 'A narrow range: little reserve at either end.',
        middle: 'A balanced range for mixed terrain.',
        high: 'A wide range, from steep climbs to fast descents.',
      },
    },
    steps: {
      heading: 'Gear steps',
      ends: ['Large jumps', 'Fine'] as readonly [string, string],
      detail: (largest: string) =>
        `Median step; largest ${largest}. Doubled gears count once; the shifting mode changes nothing.`,
      single: 'One gear: nothing to shift.',
      bands: {
        low: 'Large jumps: your cadence changes noticeably with each shift.',
        middle: 'Moderate steps; you will notice the larger ones.',
        high: 'Fine steps: your cadence barely changes between gears.',
      },
    },
  },
};

export type Messages = typeof en;
