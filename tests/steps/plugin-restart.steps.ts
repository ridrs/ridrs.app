// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  activityAthleteEvent,
  activityEquipmentEvent,
  activityStartRequestedEvent,
  definePlugin,
  measurementPowerEvent,
  metricPowerCapability,
  type PluginContext,
  physicsBicycleCapability,
  physicsRiderCapability,
  appLanguageSetService as service,
  spatialTerrainCapability,
  appLanguageState as topic,
  worldTerrainPreviewEvent,
} from '@ridrs/contracts';
import { z } from 'zod';
import { DEFAULT_BICYCLE, resolveBicycle } from '../../plugins/ui-garage/bicycle.ts';
import type { RidrsWorld } from '../support/world.ts';

function masses(world: RidrsWorld, weight: number, mass: number) {
  const host = world.ensureHost();
  const sessionId = `ride-${weight}`;
  host.publishEvent('session', activityAthleteEvent, {
    sessionId,
    athlete: { provider: 'ridrs', weight },
  });
  host.publishEvent('session', activityEquipmentEvent, {
    sessionId,
    bicycle: resolveBicycle({ ...DEFAULT_BICYCLE, mass }),
  });
}

function providers(world: RidrsWorld) {
  const host = world.ensureHost();
  const rider = host.getProvider(physicsRiderCapability);
  const bicycle = host.getProvider(physicsBicycleCapability);
  assert.ok(rider && bicycle);
  return { rider, bicycle };
}
const original = new WeakMap<RidrsWorld, ReturnType<typeof providers>>();
const physics = ['physics-rider', 'physics-bicycle'];

Given(
  'the rider and bicycle physics have received masses of {int} and {int} kg',
  async function (this: RidrsWorld, weight: number, mass: number) {
    this.realPluginIds = [...physics];
    await this.ensureHost().start();
    const pair = providers(this);
    original.set(this, pair);
    masses(this, weight, mass);
    assert.equal(pair.rider.parameters().mass.value, weight);
    assert.equal(pair.bicycle.parameters().mass.value, mass);
  },
);

When('both physics providers restart twice in the same host', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  for (let n = 0; n < 2; n++) {
    for (const id of physics) {
      await host.stopPlugin(id);
      await host.startPlugin(id);
    }
  }
});
When(
  'the next ride uses masses of {int} and {int} kg',
  function (this: RidrsWorld, weight: number, mass: number) {
    masses(this, weight, mass);
  },
);
Then(
  'the original physics providers report {int} and {int} kg with one listener each',
  function (this: RidrsWorld, weight: number, mass: number) {
    const pair = providers(this);
    assert.equal(pair.rider, original.get(this)?.rider);
    assert.equal(pair.bicycle, original.get(this)?.bicycle);
    assert.deepEqual(
      [pair.rider.parameters().mass.value, pair.bicycle.parameters().mass.value],
      [weight, mass],
    );
    for (const id of physics) assert.equal(this.ensureHost().getSubscriptionCount(id), 1);
  },
);

interface Trace {
  first?: PluginContext;
  calls: number;
  events: number;
  observations: number;
  initializations: number;
}
const traces = new WeakMap<RidrsWorld, Trace>();
function trace(world: RidrsWorld) {
  const value = traces.get(world);
  assert.ok(value?.first);
  return { ...value, first: value.first };
}
function language(world: RidrsWorld, fail?: string) {
  const bundle = world.bundle();
  const t: Trace = { calls: 0, events: 0, observations: 0, initializations: 0 };
  traces.set(world, t);
  bundle.manifests['language/manifest.json'] = JSON.stringify({
    id: 'language',
    name: 'Language',
    version: '1.0.0',
    entry: 'index.ts',
    types: ['transport'],
    provides: [],
    requires: [],
    permissions: ['observe-host'],
    persistence: ['machine'],
    state: { owns: [topic.id], watches: [topic.id] },
    services: { provides: [service.id], calls: [service.id] },
  });
  const register = (ctx: PluginContext) => {
    ctx.events.subscribe(activityStartRequestedEvent, () => {
      t.events++;
    });
    ctx.host.observe({
      onEvent: () => {
        t.observations++;
      },
    });
    ctx.clock.scheduleEvery(10000, () => {
      t.calls++;
    });
    ctx.services.provide(service, () => {
      t.calls++;
      return {};
    });
  };
  bundle.modules['language/index.ts'] = async () => ({
    default: definePlugin({
      initialize(ctx) {
        t.initializations++;
        t.first = ctx;
        if (fail === 'initialize') {
          register(ctx);
          throw new Error('initialize failed');
        }
      },
      beforeStart(ctx) {
        if (fail === 'beforeStart') {
          register(ctx);
          throw new Error('preparation failed');
        }
      },
      start(ctx) {
        ctx.state.set(topic, 'app', 'de');
        register(ctx);
        if (fail === 'start') throw new Error('start failed');
      },
    }),
  });
}
Given('a language plugin keeps its first context', async function (this: RidrsWorld) {
  language(this);
  await this.ensureHost().start();
  assert.equal(this.ensureHost().getPluginState('language'), 'started');
});
Given(
  'a language plugin fails during {string} after acquiring resources',
  function (this: RidrsWorld, hook: string) {
    language(this, hook);
  },
);
When('the language plugin restarts in the same host', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  await host.stopPlugin('language');
  await host.startPlugin('language');
  assert.equal(trace(this).initializations, 1);
  assert.notEqual(trace(this).first, host.getPluginContext('language'));
});
const inactive = { code: 'plugin-not-active' };
Then('the old language context cannot register a service', function (this: RidrsWorld) {
  const { first } = trace(this);
  assert.ok(first.signal.aborted);
  assert.throws(() => first.services.provide(service, () => ({})), inactive);
});
Then('the old language context cannot change the new start', async function (this: RidrsWorld) {
  const { first } = trace(this);
  const host = this.ensureHost();
  assert.throws(() => first.state.set(topic, 'app', 'en'), inactive);
  assert.throws(() => first.state.remove(topic, 'app'), inactive);
  assert.throws(() => first.state.watch(topic, () => {}), inactive);
  assert.throws(() => first.inputs.accept(activityStartRequestedEvent, {}), inactive);
  assert.throws(() => first.events.publish(activityStartRequestedEvent, {}), inactive);
  assert.throws(() => first.events.subscribe(activityStartRequestedEvent, () => {}), inactive);
  assert.throws(() => first.host.observe({ onEvent: () => {} }), inactive);
  assert.throws(() => first.clock.scheduleAt(0, () => {}), inactive);
  assert.throws(() => first.clock.scheduleEvery(1, () => {}), inactive);
  assert.throws(() => first.ids.next(), inactive);
  await assert.rejects(first.services.call(service, { language: 'en' }), inactive);
  assert.equal(host.getState(topic.id).get('app'), 'de');
  assert.equal(trace(this).events, 0);
  assert.equal(host.pendingTasks(), 1);
  await host.callService(service.id, { language: 'de' });
  assert.equal(trace(this).calls, 1);
});
When(
  'a language change is requested just before the provider stops',
  async function (this: RidrsWorld) {
    const host = this.ensureHost();
    const call = host.callService(service.id, { language: 'de' });
    await Promise.all([host.stopPlugin('language'), assert.rejects(call, inactive)]);
  },
);
Then('the stopped handler never runs', function (this: RidrsWorld) {
  assert.equal(trace(this).calls, 0);
});
Then('the failed language plugin has no active resources', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  const { first, observations } = trace(this);
  assert.equal(host.getPluginState('language'), 'failed');
  assert.ok(first.signal.aborted);
  assert.equal(host.pendingTasks(), 0);
  assert.equal(host.getState(topic.id).size, 0);
  assert.equal(host.getSubscriptionCount('language'), 0);
  await assert.rejects(host.callService(service.id, { language: 'de' }), {
    code: 'service-unavailable',
  });
  host.publishEvent('test', activityStartRequestedEvent, {});
  assert.equal(trace(this).observations, observations);
  assert.throws(() => first.clock.scheduleEvery(1, () => {}), inactive);
});

const preference = { name: 'language', version: 1, schema: z.string() };
When('the language plugin stops before its settings write runs', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  const write = trace(this).first.settings.machine(preference).write('de');
  await Promise.all([host.stopPlugin('language'), assert.rejects(write, inactive)]);
});
Then('only the restarted language plugin can save its settings', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  await host.startPlugin('language');
  const current = host.getPluginContext('language');
  assert.ok(current);
  const doc = current.settings.machine(preference);
  assert.equal(await doc.read(), undefined);
  await doc.write('en');
  await assert.rejects(trace(this).first.settings.machine(preference).write('de'), inactive);
  assert.equal(await doc.read(), 'en');
});

function feed(world: RidrsWorld, deviceId: string, value: number, gradient: number) {
  const host = world.ensureHost();
  const at = host.now();
  host.publishEvent('trainer', measurementPowerEvent, {
    deviceId,
    value,
    measuredAt: at,
    receivedAt: at,
    timestampOrigin: 'receive',
  });
  host.publishEvent('road', worldTerrainPreviewEvent, {
    revision: 1,
    originDistance: 0,
    spacing: 10,
    samples: [{ gradient }, { gradient }],
  });
}
Given('the power metric and terrain source are running', async function (this: RidrsWorld) {
  this.realPluginIds = ['metric-power', 'spatial-terrain'];
  await this.ensureHost().start();
  feed(this, 'old', 120, 0);
  assert.equal(this.ensureHost().getProvider(metricPowerCapability)?.latest().status, 'available');
});
When('both data sources restart in the same host', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  await host.stop();
  await host.start();
  assert.equal(host.getProvider(metricPowerCapability)?.latest().status, 'unavailable');
});
Then(
  'a different trainer supplies {int} watts and the terrain rises by {int} percent',
  function (this: RidrsWorld, watts: number, slope: number) {
    const host = this.ensureHost();
    feed(this, 'new', watts, slope / 100);
    const power = host.getProvider(metricPowerCapability)?.latest();
    assert.ok(power?.status === 'available');
    assert.equal(power.value, watts);
    assert.equal(power.deviceId, 'new');
    const terrain = host
      .getPluginContext('spatial-terrain')
      ?.spatial.reader(spatialTerrainCapability)
      .valueAt(5);
    assert.ok(terrain?.status === 'available');
    assert.equal(terrain.value.gradient, slope / 100);
  },
);

When('two stops of {string} overlap', async function (this: RidrsWorld, id: string) {
  const host = this.ensureHost();
  await Promise.all([host.stopPlugin(id), host.stopPlugin(id)]);
});

When('the same host stops and starts all plugins twice', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  for (let i = 0; i < 2; i++) {
    await host.stop();
    await host.start();
    await this.settle();
    assert.deepEqual(
      host.getDiagnostics().filter((d) => d.code === 'lifecycle-failure'),
      [],
    );
  }
});

When('two starts of the same host overlap', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  await Promise.all([host.start(), host.start()]);
});
