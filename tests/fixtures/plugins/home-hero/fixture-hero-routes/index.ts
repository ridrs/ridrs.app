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

const picture = (file: string) => new URL(`./${file}`, import.meta.url).href;

/**
 * The routes of the hero and AI picture scenarios. No scenario loads a picture, so most have no
 * file: one with a picture and its credits, one without a picture, one with an AI-made wide and
 * small picture besides its own, and one with an AI-made small picture only.
 */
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
      offer('pass-at-dusk', 'Pass at dusk', {
        hero: picture('pass-hero.jpg'),
        thumbnail: picture('pass.jpg'),
        tile: picture('pass-tile.jpg'),
        generated: ['hero', 'tile'],
        climbs: [
          {
            category: '1',
            start: 0,
            end: 10_000,
            gain: 700,
            grade: 7,
            summit: 2100,
            name: 'Example Pass',
          },
        ],
        climbNames: 'openstreetmap',
        credits: {
          author: 'Ada Example',
          source: 'Example Pictures',
          url: 'https://pictures.example.test/pass',
          license: 'CC-BY-4.0',
        },
      }),
      offer('lake-road', 'Lake road', {
        thumbnail: picture('lake-tile.jpg'),
        tile: picture('lake-tile.jpg'),
        generated: ['tile', 'thumbnail'],
      }),
    ]) {
      ctx.state.set(routeOfferState, each.id, each);
    }
  },
});
