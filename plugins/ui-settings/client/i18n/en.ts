// SPDX-License-Identifier: AGPL-3.0-or-later


import type { ControllerButton, ControllerCommand, DataSourceStatus } from '@ridrs/contracts';

/** The settings' texts in English (ADR 0072): the shape of every language. */
export const en = {
  title: 'Settings',
  intro: 'Every change takes effect at once.',
  basics: 'Basics',
  units: 'Units',
  metric: 'Metric',
  imperial: 'Imperial',
  language: 'Language',
  sounds: 'Sounds',
  on: 'On',
  off: 'Off',
  advanced: 'Advanced',
  reset: 'Reset to defaults',
  smoothing: 'Power smoothing',
  seconds: (n: number) => `${n} s`,
  frameRate: 'Frame rate',
  showFrameRate: 'Show the frame rate',
  shown: 'Shown',
  hidden: 'Hidden',
  about: 'About',
  appName: 'ridrs',
  version: (version: string) => `Version ${version}`,
  licensedUnder: 'Licensed under GNU AGPL v3 or later',
  sourceCode: 'Source code',
  licensesAndCredits: 'Licenses & credits',
  licensesIntro:
    'ridrs is free software. These are the third-party components and content it contains, each with its license.',
  loading: 'Loading…',
  back: 'Back',
  appEntry: 'ridrs itself',
  contentSection: 'Third-party content',
  componentsSection: 'Components',
  contentBy: (author: string) => `By ${author}`,
  licenseName: (license: string) => `License: ${license}`,
  trainer: 'Trainer',
  shifting: 'Virtual gears',
  shiftingApp: 'ridrs (FTMS)',
  shiftingTrainer: 'Trainer (Zwift)',
  shiftingStatus: (
    chosen: 'app' | 'trainer',
    active: 'app' | 'trainer',
    zwift: 'idle' | 'not-offered' | 'handshaking' | 'ready' | 'no-answer' | 'gears-out-of-range',
    connected: boolean,
  ) => {
    if (chosen === 'app') {
      return 'ridrs shifts the gears and sends the trainer the load over FTMS.';
    }
    if (!connected) {
      return 'The trainer shifts the gears itself, as soon as a trainer is connected.';
    }
    if (active === 'trainer') {
      return 'The trainer shifts the gears itself (Zwift protocol); its speed is the ride speed.';
    }
    return {
      idle: 'Waiting for the trainer.',
      handshaking: 'Connecting to the trainer’s own shifting…',
      ready: 'Waiting for the trainer.',
      'not-offered': 'This trainer does not offer Zwift shifting: ridrs shifts the gears over FTMS instead.',
      'no-answer': 'The trainer did not answer the Zwift handshake: ridrs shifts the gears over FTMS instead.',
      'gears-out-of-range': 'Your bicycle has gears beyond Zwift’s range (0.75 to 5.49): ridrs shifts the gears over FTMS instead.',
    }[zwift];
  },
  freewheel: 'Virtual freewheel',
  freewheelOff: 'The rider\u2019s power drives the virtual bike at all times, as before.',
  freewheelOn:
    'Coasting is real: while the pedals are slower than the virtual bike, your power does not drive it and the trainer gets its lightest load; when they catch up, the load comes back. Provisional: modelled, not yet tested on a trainer.',
  compensationNeeds: 'Only with the trainer shifting itself and the virtual freewheel on.',
  trainerOnly: 'Only with the trainer shifting itself (Zwift).',
  waitingForTrainerShifting: 'On. It takes effect as soon as the trainer shifts the gears itself.',
  compensationWaitingForFreewheel: 'On, but it takes effect only with the virtual freewheel on.',
  compensation: 'Inertia compensation',
  compensationOff: 'The trainer\u2019s own flywheel gives the inertia, as before.',
  compensationOn:
    'Going downhill, while you speed up, ridrs adds the resistance the missing inertia of the trainer would have given, so that pedalling hard in a hard gear does not run away. Only with the trainer shifting itself and the virtual freewheel on. Experimental, and the model does not show that it helps; try it only if your trainer does not emulate inertia.',
  catchUp: 'Catch-up assist',
  catchUpOff:
    'After an upshift the pedals load the legs again only once they have caught up with the bike, as on the road.',
  catchUpOn:
    'After an upshift, while your pedals are slower than the bike, ridrs sends the trainer a little more incline, so that the bike slows sooner and the load comes back sooner. The bike gets a little slower than on the road. Experimental.',
  catchUpWaitingForFreewheel: 'On, but it takes effect only with the virtual freewheel off.',
  dataSources: 'Data sources',
  athleteProfile: 'Athlete profile',
  plannedWorkouts: 'Planned workouts',
  workoutLibrary: 'Workout library',
  rideUploads: 'Ride uploads',
  allReadOnly: 'all providers, read only',
  thisDevice: 'ridrs (this device)',
  status: (status: DataSourceStatus, loadedAt?: string) =>
    ({
      ready: 'Ready',
      offline: loadedAt === undefined ? 'Offline' : `Offline · last loaded ${loadedAt}`,
      unavailable: 'Not available',
      loading: 'Loading…',
    })[status],
  riding: 'A ride is under way: a new source applies from the next ride.',
  placeholder: 'Units, sounds and smoothing are not read yet; the ride keeps metric units.',
  mediaPlace: {
    title: 'Downloaded media',
    intro: 'Where ridrs keeps videos and music. All media moves to a new place at once; you can keep using it meanwhile.',
    device: 'On this device',
    folder: 'In your folder',
    choose: 'Choose folder…',
    useDevice: 'Move back to this device',
    moveOn: 'Move the rest',
    moving: 'Moving the media here. See Jobs for the progress.',
    rest: 'Some media still lies in the place before. You can use it from there.',
    notConnected: 'Not connected. Connect the drive and restart ridrs.',
  },
  connections: 'Connected services',
  connectionsIntro:
    'Connect the services ridrs reads your profile, plan and rides from, and uploads finished rides to.',
  tabs: { general: 'General', connections: 'Data & connections', controller: 'Controller', plugins: 'Plugins' },
  plugins: {
    intro: 'The plugins of ridrs and the ones you installed. Drag the ZIP of a plugin onto the window to install it.',
    bundled: 'part of ridrs',
    installed: 'installed',
    locked: 'stays on',
    startsNext: 'starts at the next start',
    stopsNext: 'stops at the next start',
    neededBy: (ids: string) => `needed by ${ids}`,
    programs: (names: string) => `starts ${names}`,
    pending: 'Takes effect at the next start',
    reload: 'Reload',
    remove: 'Remove',
    removeOf: (name: string) => `Remove ${name}`,
  },
  controller: {
    navigation: 'Zwift Ride: menus',
    intro:
      'Which button of the controller stands for which key. Choose a command, then press the button on the controller.',
    command: 'Command',
    button: 'Button',
    commands: {
      up: 'Up',
      down: 'Down',
      left: 'Left',
      right: 'Right',
      confirm: 'Confirm (Enter)',
      back: 'Back (Escape)',
    } as Record<ControllerCommand, string>,
    buttonNames: {
      left: 'Left',
      up: 'Up',
      right: 'Right',
      down: 'Down',
      a: 'A',
      b: 'B',
      y: 'Y',
      z: 'Z',
      'shift-up-left': 'Shift up, left',
      'shift-down-left': 'Shift down, left',
      'power-up-left': 'Power-up, left',
      'on-off-left': 'On/off, left',
      'shift-up-right': 'Shift up, right',
      'shift-down-right': 'Shift down, right',
      'power-up-right': 'Power-up, right',
      'on-off-right': 'On/off, right',
    } as Record<ControllerButton, string>,
    slot: (command: string, button: string) => `${command}: ${button}`,
    waitingFor: (command: string) => `${command}: press a button on the controller`,
    pressButton: 'Press a button…',
    change: 'Change',
    cancelHint: 'Esc: cancel',
    bound: (command: string, button: string) => `${command} is on ${button} now.`,
    swapped: (command: string, button: string, other: string, otherButton: string) =>
      `${command} is on ${button} now; ${other} moved to ${otherButton}.`,
    notBindable: (button: string) => `${button} keeps its ride function. Press another button.`,
    reset: 'Reset to defaults',
    resetDone: 'The controller has its default buttons again.',
    ride: 'Zwift Ride: riding',
    rideIntro: 'These buttons keep their function during a ride.',
    fixed: {
      shiftUp: 'Shift harder',
      shiftDown: 'Shift easier',
      powerUp: 'ERG target: lower (left), raise (right)',
    },
    fixedHint: 'fixed',
  },
};

export type Messages = typeof en;
