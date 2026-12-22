// SPDX-License-Identifier: AGPL-3.0-or-later

import { ROUTE_LANDSCAPE, videoWorld } from '@ridrs/contracts';
import {
  createBundledPluginSource,
  createSilentLogger,
  DiagnosticCollector,
  type DiscoveredPlugin,
  discoverPlugins,
  resolveCapabilities,
} from '@ridrs/core';
import { createFileSystemPluginSource } from '@ridrs/core/node';
import { headlessProfile, hostContracts, nativeProfile } from '@ridrs/host-profiles';
import { expect, it } from 'vitest';
import { bundledPlugins } from '../../apps/native/src/bundled-plugins.ts';
import { expectedHeadless, expectedNative } from '../support/expected-profiles.ts';

const disk = createFileSystemPluginSource('plugins');
const bundle = createBundledPluginSource(bundledPlugins);
const diagnostics = () => new DiagnosticCollector(createSilentLogger());

function resolve(plugins: readonly DiscoveredPlugin[], log: DiagnosticCollector) {
  return resolveCapabilities(
    plugins,
    new Map(hostContracts.capabilities.map((def) => [def.id, def])),
    log,
    {
      states: new Set(hostContracts.states.map((def) => def.id)),
      services: new Map(hostContracts.services.map((def) => [def.id, def])),
    },
  );
}

it('registers each id once within its own kind of contract', () => {
  for (const definitions of Object.values(hostContracts)) {
    const ids = definitions.map((def) => def.id);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

for (const [name, source, profile, expected] of [
  ['native', bundle, nativeProfile, expectedNative],
  ['headless', disk, headlessProfile, expectedHeadless],
] as const) {
  it(`${name} resolves exactly the intended manifests before loading any plugin`, async () => {
    const log = diagnostics();
    const available = await discoverPlugins([source], log);
    const disabled = new Set<string>(profile.disabledPlugins);
    expect(available.map((plugin) => plugin.manifest.id).sort()).toEqual(
      [...expected, ...disabled].sort(),
    );
    const enabled = available.filter((plugin) => !disabled.has(plugin.manifest.id));
    const events = new Set<string>(profile.events.map((event) => event.id));
    for (const { manifest } of enabled) {
      if (!manifest.ui) continue;
      const { subscribe, publish } = manifest.ui.events;
      expect(
        [...subscribe, ...publish].filter((id) => !events.has(id)),
        manifest.id,
      ).toEqual([]);
    }
    const landscapes = enabled.flatMap(({ manifest }) =>
      (manifest.ui?.contributions ?? [])
        .filter((entry) => entry.extensionPoint === 'activity/landscape')
        .map((entry) => `${manifest.id}/${entry.id}`),
    );
    for (const id of [ROUTE_LANDSCAPE, videoWorld('test').landscape]) {
      expect(landscapes.filter((key) => key === id)).toEqual([id]);
    }
    const result = resolve(enabled, log);
    expect(log.getAll()).toEqual([]);
    expect([...result.blockedPlugins]).toEqual([]);
    expect([...result.startOrder].sort()).toEqual([...expected].sort());
  });
}

it('rejects a misspelled optional capability even without a provider', async () => {
  const log = diagnostics();
  const scenic = (await discoverPlugins([disk], log)).find(
    (p) => p.manifest.id === 'video-source-scenic',
  );
  if (!scenic) throw new Error('Missing Scenic manifest');
  const manifest = { ...scenic.manifest, optionalRequires: ['net.htpp'] };
  const result = resolve([{ ...scenic, manifest }], log);
  expect([...result.blockedPlugins]).toEqual(['video-source-scenic']);
  expect(log.getAll()).toMatchObject([
    { code: 'unknown-capability', pluginId: 'video-source-scenic' },
  ]);
});

it('ships precisely the server and client modules named by the bundled manifests', () => {
  const paths = Object.entries(bundledPlugins.manifests).flatMap(([path, raw]) => {
    const { entry, ui } = JSON.parse(raw);
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    return ui ? [folder + entry, folder + ui.client] : [folder + entry];
  });
  expect(Object.keys(bundledPlugins.modules).sort()).toEqual(paths.sort());
});
