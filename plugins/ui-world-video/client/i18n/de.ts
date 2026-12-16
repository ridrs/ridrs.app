// SPDX-License-Identifier: AGPL-3.0-or-later

import { localizeNumber } from '@ridrs/ui-sdk';
import type { Messages } from './en.ts';

/** The video world's texts in German (ADR 0072). */
export const de: Messages = {
  km: (km: string) => `${localizeNumber(km, 'de')} km`,
  complete: 'Route geschafft',
  junction: 'Abzweig',
  straight: 'Geradeaus',
  left: 'Links',
  right: 'Rechts',
  stay: 'Auf Route bleiben',
  turnRound: (title: string) => `Umdrehen · ${title}`,
  skipIntro: 'Intro überspringen',
  loading: 'Video wird geladen…',
  cannotShow: (reason: string) => `Das Video kann nicht gezeigt werden: ${reason}`,
  notOnDevice: 'Die Route ist nicht auf diesem Gerät',
  stillComing: 'Die Route kommt noch auf dieses Gerät',
};
