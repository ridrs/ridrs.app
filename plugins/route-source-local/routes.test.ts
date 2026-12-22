// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import type { MediaFiles, PickedFile, RouteImport, RouteOffer } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { LocalRoutes, routeFacts, slugOf, titleOf } from './routes.ts';

/** The invented Testpass of the Scenic fixtures: 3 km due north, 2 km at 7.5 % from 1000 m, then flat. */
const TESTPASS = readFileSync(
  new URL('../../tests/fixtures/scenic/gpx-route.gpx', import.meta.url),
  'utf8',
);

/** The media storage in memory: a file is its bytes by path. */
function memoryMedia(
  files = new Map<string, Uint8Array>(),
): MediaFiles & { files: Map<string, Uint8Array> } {
  return {
    files,
    exists: async (path) => files.has(path),
    read: async (path) => {
      const bytes = files.get(path);
      if (!bytes) throw new Error(`No file ${path}`);
      return bytes;
    },
    write: async (path, bytes) => void files.set(path, bytes),
    move: async (from, to) => {
      files.set(to, files.get(from) ?? new Uint8Array());
      files.delete(from);
    },
    remove: async (path) => {
      for (const file of [...files.keys()])
        if (file === path || file.startsWith(`${path}/`)) files.delete(file);
    },
    writeFrom: async () => {
      throw new Error('No files the app ships in this test');
    },
    location: (path) => `/media/${path}`,
    url: (path) => `media://${path}`,
    entries: async (folder) =>
      [...files]
        .filter(([file]) => file.startsWith(`${folder}/`))
        .map(([file, bytes]) => ({ path: file.slice(folder.length + 1), size: bytes.length })),
    stream: async () => {
      throw new Error('the memory media streams nothing');
    },
  };
}

/** A GPX the rider chose, copied into the media storage in memory. */
function chosen(media: ReturnType<typeof memoryMedia>, name: string, text: string): PickedFile {
  const bytes = new TextEncoder().encode(text);
  return {
    name,
    size: bytes.length,
    peek: async () => ({ bytes }),
    copyTo: async (target) => void media.files.set(target, bytes),
    extractTo: async () => {
      throw new Error('A GPX is no ZIP');
    },
  };
}

function setup(file?: PickedFile, media = memoryMedia()) {
  const offers = new Map<string, RouteOffer>();
  const importer: RouteImport[] = [];
  const routes = new LocalRoutes({
    offer: (id, offer) => (offer ? offers.set(id, offer) : offers.delete(id)),
    importer: (state) => state && importer.push(state),
  });
  const pick = { pick: async () => file };
  return { routes, offers, importer, media, connect: () => routes.connect({ media, pick }) };
}

describe('routeFacts', () => {
  it('reads the length, the climb, a profile and the climbs of a route GPX', () => {
    const facts = routeFacts(TESTPASS);
    expect(facts.title).toBe('Testpass');
    expect(facts.distance).toBeGreaterThan(2990);
    expect(facts.distance).toBeLessThan(3010);
    expect(facts.ascent).toBeCloseTo(150, 0);
    expect(facts.sparkline).toHaveLength(200);
    expect(facts.sparkline[0]).toBe(1000);
    expect(facts.sparkline.at(-1)).toBe(1150);
    expect(facts.climbs).toHaveLength(1);
    expect(facts.climbs[0]?.summit).toBeCloseTo(1150, 0);
  });

  it('refuses a GPX without a track', () => {
    expect(() => routeFacts('<gpx><metadata><name>x</name></metadata></gpx>')).toThrow(
      'two points',
    );
  });

  it('names a route from its file and its folder from its title', () => {
    expect(titleOf('Ötztaler_Radmarathon.gpx')).toBe('Ötztaler Radmarathon');
    expect(slugOf('Ötztaler Radmarathon')).toBe('otztaler-radmarathon');
  });
});

describe('LocalRoutes', () => {
  it('imports a chosen GPX as a route ridden in the route world, there again after a restart', async () => {
    const { routes, offers, importer, media, connect } = setup();
    const file = chosen(media, 'Testpass.gpx', TESTPASS);
    const first = setup(file, media);
    await first.connect();
    expect(first.importer.at(-1)).toEqual({ kind: 'route', state: 'idle' });
    expect(await first.routes.import()).toBe(true);
    expect(first.offers.get('route-source-local/testpass')?.availability.state).toBe('importing');
    await first.routes.settled();
    const offer = first.offers.get('route-source-local/testpass');
    expect(offer).toMatchObject({
      kind: 'route',
      title: 'Testpass',
      ascent: 150,
      availability: {
        state: 'ready',
        files: { 'route.gpx': 'media://videos/route-source-local/testpass/route.gpx' },
        removable: true,
      },
      world: { landscape: 'ui-world-route/landscape', route: 'route-source-local/testpass' },
    });

    await connect();
    expect(offers.get('route-source-local/testpass')).toEqual(offer);
    expect(importer.at(-1)).toEqual({ kind: 'route', state: 'idle' });

    await routes.remove('route-source-local/testpass');
    expect(offers.has('route-source-local/testpass')).toBe(false);
    expect([...media.files.keys()].filter((path) => path.endsWith('.gpx'))).toEqual([]);
  });

  it('says why a GPX without a track is no route, and keeps nothing of it', async () => {
    const media = memoryMedia();
    const { routes, offers, importer, connect } = setup(
      chosen(media, 'Leer.gpx', '<gpx></gpx>'),
      media,
    );
    await connect();
    await routes.import();
    await routes.settled();
    expect(offers.size).toBe(0);
    expect(importer.at(-1)).toEqual({
      kind: 'route',
      state: 'failed',
      file: 'Leer.gpx',
      reason: 'The GPX has no track with two points or more',
    });
    expect([...media.files.keys()].filter((path) => path.endsWith('.gpx'))).toEqual([]);
  });
});
