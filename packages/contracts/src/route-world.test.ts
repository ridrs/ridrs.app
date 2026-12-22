// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { type RouteOffer, routeOfferForWorld, videoWorld } from './index.ts';

function video(id: string, route = id, landscape = 'other/landscape'): RouteOffer {
  return {
    id,
    kind: 'video',
    title: id,
    tags: {},
    distance: 3000,
    ascent: 200,
    availability: { state: 'ready' },
    world: { landscape, route },
  };
}

describe('matching a recorded world to a current offer', () => {
  it('keeps the original wire format and exact matches take precedence', () => {
    const saved = videoWorld('east');
    expect(saved).toEqual({ landscape: 'ui-world-video/landscape', route: 'east' });
    const exact = video('original/east', 'east', saved.landscape);
    expect(routeOfferForWorld(saved, [video('other/east', 'east'), exact])).toBe(exact);
  });

  it('recognises a stable offer ID after the renderer changes its local name', () => {
    const current = video('source/east', 'renamed');
    const saved = Object.freeze({ ...videoWorld(current.id), entry: 220 });
    expect(routeOfferForWorld(saved, [current])).toBe(current);
    expect(saved.route).toBe('source/east');
  });

  it('never guesses between providers or matches a non-video using a short name', () => {
    const saved = videoWorld('east');
    const a = video('a/east', 'east');
    const b = video('b/east', 'east');
    expect(routeOfferForWorld(saved, [a])).toBe(a);
    expect(routeOfferForWorld(saved, [a, b])).toBeUndefined();
    expect(routeOfferForWorld(saved, [{ ...a, kind: 'route' }])).toBeUndefined();
    expect(routeOfferForWorld(saved, [{ ...a, onlyInRoutes: true }])).toBeUndefined();
    expect(routeOfferForWorld({ landscape: 'demo/world', route: 'east' }, [a])).toBeUndefined();
    expect(routeOfferForWorld(undefined, [a])).toBeUndefined();
  });
});
