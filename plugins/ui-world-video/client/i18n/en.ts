// SPDX-License-Identifier: AGPL-3.0-or-later

/** The video world's texts in English (ADR 0072): the shape of every language. */
export const en = {
  km: (km: string) => `${km} km`,
  complete: 'Route complete',
  junction: 'Junction',
  straight: 'Straight on',
  left: 'Left',
  right: 'Right',
  stay: 'Stay on route',
  turnRound: (title: string) => `Turn round · ${title}`,
  skipIntro: 'Skip intro',
  loading: 'Loading the video…',
  cannotShow: (reason: string) => `The video cannot be shown: ${reason}`,
  notOnDevice: 'the route is not on this device',
  stillComing: 'the route is still coming to this device',
};

export type Messages = typeof en;
