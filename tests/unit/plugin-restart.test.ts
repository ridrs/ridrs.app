// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import {
  type EventEnvelope,
  activityStartRequestedEvent as event,
  type PluginContext,
  type PluginDefinition,
  metricPowerCapability as power,
  type SpatialSeriesWriter,
  appLanguageSetService as service,
  type TemporalSeriesWriter,
  type TerrainPoint,
  spatialTerrainCapability as terrain,
} from '@ridrs/contracts';
import { createBundledPluginSource, PluginHost, type PluginHostOptions } from '@ridrs/core';
import { afterEach, expect, it, vi } from 'vitest';

const hosts: PluginHost[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.dispose();
});

function create(definition: PluginDefinition, options: Partial<PluginHostOptions> = {}) {
  const source = createBundledPluginSource({
    manifests: {
      'source/manifest.json': JSON.stringify({
        id: 'source',
        name: 'Source',
        version: '1.0.0',
        entry: 'index.ts',
        types: ['transport'],
        requires: [],
        provides: [power.id, terrain.id],
        services: { calls: [service.id] },
      }),
    },
    modules: {
      'source/index.ts': async () => ({
        default: {
          initialize(ctx: PluginContext) {
            ctx.capabilities.provide(power, {
              latest: () => ({ status: 'unavailable', unit: 'W', reason: 'no-source', since: 0 }),
            });
            ctx.capabilities.provide(terrain, {
              channels: { gradient: 'linear', surface: 'step' },
            });
            return definition.initialize?.(ctx);
          },
          start: definition.start,
          stop: definition.stop,
          dispose: definition.dispose,
        },
      }),
    },
  });
  const host = new PluginHost({
    sources: [source],
    capabilities: [power, terrain],
    events: [event],
    services: [service],
    timeSource: { now: () => 1000 },
    ...options,
  });
  hosts.push(host);
  return host;
}

const inactive = { code: 'plugin-not-active' };
const window = {
  sourceId: 'road',
  revision: 1,
  originDistance: 0,
  spacing: 10,
  samples: [
    { gradient: 0, surface: 'asphalt' as const },
    { gradient: 0.1, surface: 'asphalt' as const },
  ],
};
it('revokes both writers and freshness registrations even inside a new valid turn', async () => {
  const writers: {
    ctx: PluginContext;
    time: TemporalSeriesWriter;
    space: SpatialSeriesWriter<TerrainPoint>;
  }[] = [];
  const host = create({
    start(ctx) {
      writers.push({
        ctx,
        time: ctx.temporal.writer(power, { strategy: 'hold' }),
        space: ctx.spatial.writer(terrain, { channels: { gradient: 'linear', surface: 'step' } }),
      });
    },
  });
  await host.start();
  const first = writers[0];
  assert.ok(first);
  const reader = first.ctx.temporal.reader(power);
  await host.stopPlugin('source');
  await host.startPlugin('source');
  const current = writers[1];
  assert.ok(current);
  expect(current.ctx.instance).toBe(first.ctx.instance);
  expect(current.ctx.signal).not.toBe(first.ctx.signal);
  expect(() => reader.onFreshnessChange(() => {})).toThrowError(expect.objectContaining(inactive));
  expect(() => first.ctx.temporal.combine([reader], () => {})).toThrowError(
    expect.objectContaining(inactive),
  );
  expect(() =>
    first.ctx.capabilities.provide(terrain, { channels: { gradient: 'linear', surface: 'step' } }),
  ).toThrowError(expect.objectContaining(inactive));
  // Host turns report exceptions as diagnostics. Collect results and assert outside the turn.
  const refused: unknown[] = [];
  const accepted: unknown[] = [];
  host.input(() => {
    const sample = { sourceId: 'trainer', value: 210, measuredAt: 1000, receivedAt: 1000 };
    for (const action of [
      () => first.time.reset(),
      () => first.time.record(sample),
      () => first.time.markUnavailable('disconnected', 1000),
      () => first.space.write(window),
    ]) {
      try {
        action();
      } catch (e) {
        refused.push(e);
      }
    }
    accepted.push(current.time.record(sample), current.space.write(window));
  });
  expect(refused).toMatchObject([inactive, inactive, inactive, inactive]);
  expect(accepted).toEqual(['accepted', 'accepted']);
  expect(host.getDiagnostics()).toEqual([]);
});

it('binds a queued call and a pending reply to the caller, including a host-owned service', async () => {
  const host = create({});
  let finish!: () => void;
  const pending = new Promise<Record<string, never>>((resolve) => {
    finish = () => resolve({});
  });
  const handler = vi.fn(() => pending);
  host.provideService('root', service, handler);
  await host.start();
  const ctx = host.getPluginContext('source');
  if (!ctx) throw new Error('source was not started');
  const first = ctx.services.call(service, { language: 'en' });
  await Promise.resolve();
  const second = ctx.services.call(service, { language: 'de' });
  const checked = Promise.all([
    expect(first).rejects.toMatchObject(inactive),
    expect(second).rejects.toMatchObject(inactive),
  ]);
  await host.stopPlugin('source');
  await host.startPlugin('source');
  finish();
  await checked;
  expect(handler).toHaveBeenCalledTimes(1);
});

it('replays a valid input held across stop exactly once and refuses new input from that start', async () => {
  const recorded: EventEnvelope[] = [];
  const received: EventEnvelope[] = [];
  const definition: PluginDefinition = {
    start(ctx) {
      ctx.events.subscribe(event, (e) => received.push(e));
    },
  };
  const live = create(definition, {
    continueFrom: { start: 1000, runId: 'ride', file: 'ride.jsonl' },
  });
  live.observe('recorder', {
    onEvent: (e) => {
      if (e.input) recorded.push(e);
    },
  });
  await live.start();
  const ctx = live.getPluginContext('source');
  if (!ctx) throw new Error('source was not started');
  ctx.inputs.accept(event, {});
  await live.stopPlugin('source');
  await live.startPlugin('source');
  expect(() => ctx.inputs.accept(event, {})).toThrowError(expect.objectContaining(inactive));
  expect(received).toHaveLength(0);
  live.goLive();
  expect(recorded).toHaveLength(1);
  expect(received).toEqual(recorded);
  const replay = create(definition, { replay: { start: 1000, runId: 'ride' } });
  await replay.start();
  assert.ok(recorded[0]);
  replay.injectInput(recorded[0], event);
  replay.advanceTo(1000);
  expect(received).toHaveLength(2);
  expect(received[1]).toEqual(recorded[0]);
});

it('initializes and disposes once across full host restarts and releases a failed restart', async () => {
  const initialize = vi.fn();
  const dispose = vi.fn();
  let starts = 0;
  const host = create({
    initialize,
    dispose,
    start(ctx) {
      ctx.clock.scheduleEvery(5000, () => {});
      ctx.events.subscribe(event, () => {});
      if (++starts === 3) throw new Error('failed restart');
    },
  });
  await host.start();
  await host.stop();
  await host.start();
  await host.stopPlugin('source');
  await host.startPlugin('source');
  expect(host.getPluginState('source')).toBe('failed');
  expect(host.getProvider(power)).toBeUndefined();
  expect(host.pendingTasks()).toBe(0);
  expect(host.getSubscriptionCount('source')).toBe(0);
  await host.dispose();
  await host.dispose();
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(dispose).toHaveBeenCalledTimes(1);
});
