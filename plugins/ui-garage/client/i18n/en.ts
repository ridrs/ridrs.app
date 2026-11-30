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
  editorIntro: 'Make, gears and shifting of your bicycle. Nothing changes until you save.',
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
  gears: (count: number, easiest: string, hardest: string) =>
    count === 1 ? `1 gear, ${easiest}` : `${count} gears, ${easiest} to ${hardest}`,
  manual: {
    paddles: 'The right paddle shifts the rear harder, the left one easier; both together switch the chainring.',
    paddlesOneRing: 'The right paddle shifts harder, the left one easier.',
    oneRing: 'Both shifters shift the rear.',
  },
  modes: {
    manual: { label: 'Manual', about: 'The left shifter moves the front derailleur, the right one the rear.' },
    'semi-synchro': {
      label: 'Semi-synchro',
      about: 'You shift the front; the rear shifts two sprockets the other way by itself.',
    },
    'full-synchro': {
      label: 'Full synchro',
      about: 'You shift with the right shifter only; the front switches by itself at the shift points.',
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
};

export type Messages = typeof en;
