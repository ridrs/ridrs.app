// SPDX-License-Identifier: AGPL-3.0-or-later

import { definePlugin, type RouteOffer, routeOfferState } from '@ridrs/contracts';

const offer = (id: string, title: string, picture: Partial<RouteOffer> = {}): RouteOffer => ({
  id: `fixture-hero/${id}`,
  kind: 'world',
  title,
  distance: 20_000,
  ascent: 150,
  duration: 40 * 60,
  tags: {},
  availability: { state: 'ready' },
  world: { landscape: 'fixture-hero/landscape', route: id },
  ...picture,
});

/** Two routes for the hero scenarios: one with a picture and its credits, one without a picture. */
export default definePlugin({
  start(ctx) {
    for (const each of [
      offer('coast-at-dawn', 'Coast at dawn', {
        thumbnail: new URL('./coast-at-dawn.jpg', import.meta.url).href,
        tile: new URL('./coast-at-dawn.jpg', import.meta.url).href,
        credits: {
          author: 'Ada Example',
          source: 'Example Pictures',
          url: 'https://pictures.example.test/coast-at-dawn',
          license: 'CC-BY-4.0',
        },
      }),
      offer('plain-loop', 'Plain loop'),
    ]) {
      ctx.state.set(routeOfferState, each.id, each);
    }
  },
});
