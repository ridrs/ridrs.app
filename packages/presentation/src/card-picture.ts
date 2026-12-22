// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteOffer } from '@ridrs/contracts';

/** The picture a small view of a route shows (a card, a row), and whether AI made it. */
export function cardPicture(offer: Pick<RouteOffer, 'tile' | 'thumbnail' | 'generated'>): {
  readonly image: string | undefined;
  readonly generated: boolean;
} {
  const which = offer.tile === undefined ? 'thumbnail' : 'tile';
  return { image: offer[which], generated: offer.generated?.includes(which) === true };
}
