// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { type DataTable, Given, Then, When } from '@cucumber/cucumber';
import {
  type CompletedWorkout,
  type DataSource,
  DEFAULT_PROVIDER,
  exportFitState,
  linkIdOf,
  recordingRideState,
  trainingHistoryState,
} from '@ridrs/contracts';
import { pacing, socketConfig } from '@ridrs/remote-provider';
import { waitFor } from '@testing-library/dom';
import { uploadPolling } from '../../plugins/planner-strava/index.ts';
import { parseDuration } from '../support/simulated-intervals-icu.ts';
import { DEFAULT_STRAVA_SCOPES, SimulatedStrava } from '../support/simulated-strava.ts';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv, useRealPlugins } from './devices-and-metrics.steps.ts';
import { rideFiles, useSimulatedIntervalsIcu } from './training.steps.ts';

const STRAVA_TOKENS_KEY = 'strava.tokens';
const stravaSimulations = new WeakMap<RidrsWorld, SimulatedStrava>();

export function simulatedStrava(world: RidrsWorld): SimulatedStrava {
  const sim = stravaSimulations.get(world);
  assert.ok(sim, 'Expected the simulated Strava');
  return sim;
}

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

function shownScreen(world: RidrsWorld): HTMLElement {
  const screen = [...ui(world).querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

Given(
  'the ridrs plugins {string} together with the simulated Strava',
  async function (this: RidrsWorld, pluginsCsv: string) {
    await useRealPlugins(this, splitCsv(pluginsCsv));
    pacing.minIntervalMs = 0;
    pacing.writeSpacingMs = 0;
    socketConfig.reconnectBaseMs = 20;
    socketConfig.reconnectMaxMs = 80;
    uploadPolling.intervalMs = 0;
    const simulation = new SimulatedStrava();
    stravaSimulations.set(this, simulation);
    const behavior = this.getBehavior('simulated-strava');
    behavior.providedImplementations.set('net.http', simulation.http);
    behavior.providedImplementations.set('auth.browser-sign-in', simulation.signIn);
    behavior.providedImplementations.set('storage.secrets', simulation.secretStore);
    behavior.providedImplementations.set('net.websocket', simulation.mailbox.webSocket);
    await this.writeProbePluginFolder({
      folder: 'simulated-strava',
      id: 'simulated-strava',
      types: ['test'],
      provides: ['net.http', 'auth.browser-sign-in', 'storage.secrets', 'net.websocket'],
    });
    if (!this.realPluginIds.includes('recording-session')) {
      await this.writeProbePluginFolder({
        folder: 'test-recorder',
        id: 'test-recorder',
        types: ['recording'],
        state: { owns: [recordingRideState.id] },
      });
    }
    this.useMemoryStorage();
  },
);

Given(
  'Strava knows the athlete {string} {string} with an FTP of {int} W and a weight of {float} kg',
  function (this: RidrsWorld, firstname: string, lastname: string, ftp: number, weight: number) {
    const sim = simulatedStrava(this);
    sim.athlete = { id: 67890, firstname, lastname, ftp, weight };
  },
);

Given(
  'the athlete granted Strava only the scopes {string}',
  function (this: RidrsWorld, scopes: string) {
    simulatedStrava(this).grantedScopes = scopes;
  },
);

Given('the secret store holds valid Strava tokens', function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  sim.secrets.set(
    STRAVA_TOKENS_KEY,
    JSON.stringify({
      accessToken: sim.token,
      refreshToken: sim.refreshToken,
      expiresAt: sim.expiresAt,
      scopes: sim.grantedScopes.split(',').map((s) => s.trim()),
    }),
  );
});

Given(
  'the secret store holds an expired Strava access token with a valid refresh token',
  function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    sim.expiresAt = Math.floor(Date.UTC(2026, 10, 4, 7, 0, 0) / 1000);
    sim.secrets.set(
      STRAVA_TOKENS_KEY,
      JSON.stringify({
        accessToken: sim.token,
        refreshToken: sim.refreshToken,
        expiresAt: sim.expiresAt,
        scopes: DEFAULT_STRAVA_SCOPES.split(','),
      }),
    );
  },
);

Given(
  'the secret store holds an expired Strava access token with a revoked refresh token',
  function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    sim.expiresAt = Math.floor(Date.UTC(2026, 10, 4, 7, 0, 0) / 1000);
    sim.refuseRefresh = true;
    sim.secrets.set(
      STRAVA_TOKENS_KEY,
      JSON.stringify({
        accessToken: sim.token,
        refreshToken: sim.refreshToken,
        expiresAt: sim.expiresAt,
        scopes: DEFAULT_STRAVA_SCOPES.split(','),
      }),
    );
  },
);

/** The athlete acts once the sign-in page is there: the planner opens it after its state is made. */
async function browserShowsStravaSignIn(world: RidrsWorld): Promise<void> {
  const sim = simulatedStrava(world);
  await world.waitForIo(() => sim.signInWaiting, 'the Strava sign-in page');
}

Given('the Strava system hands ridrs deep links to the app', function (this: RidrsWorld) {
  simulatedStrava(this).deepLink = true;
});

When('the athlete approves the Strava sign-in', async function (this: RidrsWorld) {
  await browserShowsStravaSignIn(this);
  simulatedStrava(this).approveSignIn();
  await this.settle();
});

When('the athlete declines the Strava sign-in', async function (this: RidrsWorld) {
  await browserShowsStravaSignIn(this);
  simulatedStrava(this).declineSignIn();
  await this.settle();
});

When('the Strava browser returns a code with a different state', async function (this: RidrsWorld) {
  await browserShowsStravaSignIn(this);
  simulatedStrava(this).returnDifferentState();
  await this.settle();
});

Given(
  'the Strava host is restarted while Strava is unreachable',
  async function (this: RidrsWorld) {
    await this.settle();
    await this.disposeHost();
    simulatedStrava(this).reachable = false;
    await this.ensureHost().start();
    await this.settle();
  },
);

Then(
  'the Strava browser was opened at {string} with:',
  async function (this: RidrsWorld, expectedOriginPath: string, table: DataTable) {
    const sim = simulatedStrava(this);
    await waitFor(() => assert.ok(sim.openedUrls.length > 0, 'Expected the browser to be opened'));
    const opened = new URL(sim.openedUrls.at(-1) ?? '');
    assert.equal(`${opened.origin}${opened.pathname}`, expectedOriginPath);
    assert.ok(
      (opened.searchParams.get('state') ?? '').length >= 16,
      'Expected a random OAuth state',
    );
    for (const [key, expected] of table.rows()) {
      assert.equal(opened.searchParams.get(key ?? ''), expected);
    }
  },
);

Then('the Strava browser was not opened', function (this: RidrsWorld) {
  assert.deepEqual(simulatedStrava(this).openedUrls, []);
});

Then(
  'the relay exchanged the Strava code without a client secret',
  async function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    await waitFor(() => {
      const exchanges = sim.relayTokenRequests.filter((r) => r.path === '/strava/oauth/token');
      assert.equal(exchanges.length, 1);
      assert.equal('client_secret' in (exchanges[0]?.body ?? {}), false);
    });
  },
);

Then('the relay refreshed the Strava token once', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await waitFor(() => {
    const refreshes = sim.relayTokenRequests.filter((r) => r.path === '/strava/oauth/refresh');
    assert.equal(refreshes.length, 1);
  });
});

Then('the secret store holds the Strava tokens', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await waitFor(() => {
    const raw = sim.secrets.get(STRAVA_TOKENS_KEY);
    assert.ok(raw, 'Expected strava.tokens in the secret store');
    const parsed = JSON.parse(raw) as { accessToken?: string; refreshToken?: string };
    assert.equal(parsed.accessToken, sim.token);
    assert.equal(parsed.refreshToken, sim.refreshToken);
  });
});

Then('the secret store holds no Strava tokens', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await waitFor(() => assert.equal(sim.secrets.has(STRAVA_TOKENS_KEY), false));
});

Then(
  'no event, app state or app file contains any Strava token',
  async function (this: RidrsWorld) {
    await this.settle();
    const tokens = ['strava-access-token-', 'strava-refresh-token-'];
    const decoder = new TextDecoder();
    const haystacks = [
      JSON.stringify(this.tapped),
      JSON.stringify(this.stateWrites),
      JSON.stringify(this.serviceTraffic),
      ...[...this.useMemoryStorage().files.values()].map((bytes) => decoder.decode(bytes)),
      ...[...this.settingsFiles.files.values()].map((bytes) => decoder.decode(bytes)),
    ];
    for (const haystack of haystacks) {
      for (const secret of tokens) {
        assert.equal(
          haystack.includes(secret),
          false,
          `Found leaked Strava token fragment "${secret}"`,
        );
      }
    }
  },
);

Then('the Strava sign-in came back as a deep link', function (this: RidrsWorld) {
  assert.equal(simulatedStrava(this).lastCallbackWasDeepLink, true);
});

Then('the Strava relay was told the sign-in succeeded', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await waitFor(() =>
    assert.deepEqual(
      sim.mailbox.signInResults.map((r) => r.ok),
      [true],
    ),
  );
});

Then('Strava received {string}', async function (this: RidrsWorld, call: string) {
  const sim = simulatedStrava(this);
  await waitFor(() =>
    assert.ok(sim.countRequests(call) >= 1, `Calls: ${sim.requestLines().join(', ')}`),
  );
});

Then(
  'Strava received {string} with a weight of {float} kg',
  async function (this: RidrsWorld, call: string, weight: number) {
    const sim = simulatedStrava(this);
    await waitFor(() => {
      assert.ok(sim.countRequests(call) >= 1, `Calls: ${sim.requestLines().join(', ')}`);
      assert.equal(sim.athlete.weight, weight);
    });
  },
);

Then(
  'the Strava power zones in Me have upper bounds {string} % FTP and an open last zone',
  async function (this: RidrsWorld, boundsCsv: string) {
    const expected = splitCsv(boundsCsv);
    await waitFor(() => {
      const inputs = [
        ...shownScreen(this).querySelectorAll<HTMLInputElement>(
          '[data-testid="power-zones"] input[type="number"]',
        ),
      ];
      assert.deepEqual(
        inputs.map((i) => i.value),
        expected,
      );
      assert.ok(
        shownScreen(this).querySelector(`[data-testid="power-zone-${expected.length + 1}-bound"]`),
      );
    });
  },
);

Then(
  'the Strava heart rate zones in Me have upper bounds {string} bpm and an open last zone',
  async function (this: RidrsWorld, boundsCsv: string) {
    const expected = splitCsv(boundsCsv);
    await waitFor(() => {
      const inputs = [
        ...shownScreen(this).querySelectorAll<HTMLInputElement>(
          '[data-testid="heartRate-zones"] input[type="number"]',
        ),
      ];
      assert.deepEqual(
        inputs.map((i) => i.value),
        expected,
      );
      assert.ok(
        shownScreen(this).querySelector(
          `[data-testid="heartRate-zone-${expected.length + 1}-bound"]`,
        ),
      );
    });
  },
);

// ---- Uploads ----------------------------------------------------------------------------------

Given(
  'Strava processes an upload after {int} questions',
  function (this: RidrsWorld, polls: number) {
    simulatedStrava(this).pollsBeforeReady = polls;
  },
);

Given('Strava finds every upload a duplicate of an activity it has', function (this: RidrsWorld) {
  simulatedStrava(this).uploadProcessingError = 'ride.fit duplicate of activity 4242';
});

Given('Strava cannot process uploaded files', function (this: RidrsWorld) {
  simulatedStrava(this).uploadProcessingError = 'Improperly formatted data.';
});

Then(
  "Strava received the ride's FIT file as a virtual trainer ride with the session as its external id",
  async function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    const { fit } = await rideFiles(this);
    await this.waitForIo(() => sim.uploads.length > 0, 'an upload to reach Strava');
    assert.equal(sim.uploads.length, 1);
    const [upload] = sim.uploads;
    const session = this.stateValues<{ sessionId: string }>(exportFitState.id).at(-1);
    assert.equal(upload?.externalId, linkIdOf(session?.sessionId ?? ''));
    assert.equal(upload?.dataType, 'fit');
    assert.equal(upload?.trainer, '1');
    assert.equal(upload?.sportType, 'VirtualRide');
    assert.equal(upload?.fileName, fit.slice(fit.lastIndexOf('/') + 1));
    assert.deepEqual(upload?.bytes, this.memoryFiles?.files.get(fit));
  },
);

Then('Strava received {int} upload(s)', async function (this: RidrsWorld, expected: number) {
  await waitFor(() => assert.equal(simulatedStrava(this).uploads.length, expected));
});

Then(
  'Strava was asked {int} times how the upload goes',
  async function (this: RidrsWorld, expected: number) {
    await waitFor(() => assert.equal(simulatedStrava(this).uploadPolls.length, expected));
  },
);

// ---- Rides done (training.history) ------------------------------------------------------------

/** Local `date` at `time`: the rider's local time, as the fake clock has it. */
function localTime(date: string, time = '00:00'): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y ?? 0, (mo ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0).getTime();
}

/** Strava's `start_date_local`: the local time written as if it were UTC. */
function stravaLocal(at: number): string {
  const local = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}:${pad(local.getSeconds())}Z`;
}

let nextStravaActivityId = 12_000_001;

/** An activity of `GET /api/v3/athlete/activities`, with the fields Strava has. */
function stravaActivity(fields: {
  readonly name: string;
  readonly type: string;
  readonly at: number;
  readonly movingTime: number;
  readonly externalId?: string;
}): Record<string, unknown> {
  return {
    id: nextStravaActivityId++,
    name: fields.name,
    type: fields.type,
    sport_type: fields.type,
    start_date: new Date(fields.at).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    start_date_local: stravaLocal(fields.at),
    moving_time: fields.movingTime,
    elapsed_time: fields.movingTime,
    trainer: fields.type === 'VirtualRide',
    // Relative Effort: not a training load, never shown as one.
    suffer_score: 42,
    external_id: fields.externalId ?? null,
  };
}

Given('Strava has done:', function (this: RidrsWorld, table: DataTable) {
  const sim = simulatedStrava(this);
  for (const row of table.hashes()) {
    sim.activities.push(
      stravaActivity({
        name: row.name ?? '',
        type: row.type ?? 'Ride',
        at: localTime(row.date ?? '', row.start ?? '08:00'),
        movingTime: parseDuration(row.duration ?? '0s'),
        ...(row['external id'] ? { externalId: row['external id'] } : {}),
      }),
    );
  }
});

When('Strava has the uploaded rides as activities', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await this.settle();
  const rides =
    this.stateValues<DataSource<{ workouts: CompletedWorkout[] }>>(trainingHistoryState.id)
      .filter((source) => source.provider === DEFAULT_PROVIDER)
      .at(-1)?.data?.workouts ?? [];
  assert.ok(sim.uploads.length > 0, 'Nothing was uploaded to Strava');
  for (const upload of sim.uploads) {
    const ride = rides.find((each) => each.externalId === upload.externalId);
    assert.ok(ride?.startedAt !== undefined, `No ride of this device for ${upload.externalId}`);
    sim.activities.push(
      stravaActivity({
        name: 'Ride',
        type: 'VirtualRide',
        at: ride.startedAt,
        movingTime: ride.durationSeconds ?? 60,
        ...(upload.externalId ? { externalId: upload.externalId } : {}),
      }),
    );
  }
});

When('Strava no longer has {string}', function (this: RidrsWorld, name: string) {
  const sim = simulatedStrava(this);
  sim.activities = sim.activities.filter((activity) => activity.name !== name);
});

Given('the simulated Strava forgets the requests so far', async function (this: RidrsWorld) {
  await this.settle();
  simulatedStrava(this).requests.length = 0;
  simulatedStrava(this).mailbox.requests.length = 0;
});

Then(
  'Strava received {int} requests {string}',
  async function (this: RidrsWorld, expected: number, call: string) {
    const sim = simulatedStrava(this);
    await this.settle();
    if (expected > 0) {
      await this.waitForIo(() => sim.countRequests(call) >= expected, `${expected} × ${call}`);
    }
    assert.equal(sim.countRequests(call), expected, `Calls: ${sim.requestLines().join(', ')}`);
  },
);

Then('Strava was asked for the activities 100 at a time', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await this.waitForIo(
    () => sim.countRequests('GET /api/v3/athlete/activities') > 0,
    'a read of the activities',
  );
  for (const request of sim.requests) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/v3/athlete/activities') continue;
    assert.equal(url.searchParams.get('per_page'), '100');
    assert.match(url.searchParams.get('after') ?? '', /^\d+$/);
    assert.match(url.searchParams.get('before') ?? '', /^\d+$/);
  }
});

/** The rides of Strava as its `training.history` has them. */
function stravaHistory(
  world: RidrsWorld,
): DataSource<{ workouts: CompletedWorkout[] }> | undefined {
  return world
    .stateValues<DataSource<{ workouts: CompletedWorkout[] }>>(trainingHistoryState.id)
    .filter((source) => source.provider === 'strava')
    .at(-1);
}

Then(
  'the rides of Strava are read only and have no training load',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const source = stravaHistory(this);
      assert.ok(source?.data && source.data.workouts.length > 0, 'Strava lists no rides');
      assert.equal(source.writable, false);
      assert.equal(source.remote, true);
      for (const ride of source.data.workouts) {
        assert.equal(ride.trainingLoad, undefined, `"${ride.name}" has a training load`);
      }
    });
  },
);

Then('the rides of Strava hold {int} rides', async function (this: RidrsWorld, expected: number) {
  await waitFor(() => assert.equal(stravaHistory(this)?.data?.workouts.length, expected));
});

// ---- The relay's mailbox for Strava (ADR 0116) ------------------------------------------------

const STRAVA_MAILBOX_SECRETS = [
  'strava-mailbox.sign-private',
  'strava-mailbox.enc-private',
  'strava-mailbox.device-id',
];

Then('the relay registered a device for Strava', async function (this: RidrsWorld) {
  const mailbox = simulatedStrava(this).mailbox;
  await this.waitForIo(() => mailbox.device !== undefined, 'the device to be registered');
  assert.deepEqual(mailbox.providersSeen, ['strava']);
});

Then(
  'the relay got the Strava access token once, in the registration',
  async function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    await this.settle();
    assert.deepEqual(sim.mailbox.tokensSeen, [sim.token]);
    assert.equal(sim.mailbox.count('POST /devices'), 1);
  },
);

Then(
  'the secret store holds the keys and the device id of the Strava mailbox',
  async function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    await this.waitForIo(
      () => STRAVA_MAILBOX_SECRETS.every((key) => sim.secrets.has(key)),
      'the Strava mailbox keys in the secret store',
    );
  },
);

Then(
  'the secret store holds no keys and no device id of the Strava mailbox',
  async function (this: RidrsWorld) {
    const sim = simulatedStrava(this);
    await this.waitForIo(
      () => STRAVA_MAILBOX_SECRETS.every((key) => !sim.secrets.has(key)),
      'the Strava mailbox keys to be gone',
    );
  },
);

/** The relay seals what Strava's webhook said (`web/src/mailbox.js`): the type, the activity, the time. */
When(
  'Strava sends the webhook {string} for {string}',
  async function (this: RidrsWorld, type: string, name: string) {
    const sim = simulatedStrava(this);
    await this.waitForIo(() => sim.mailbox.device !== undefined, 'the device to be registered');
    const known = sim.activities.find((activity) => activity.name === name);
    const objectId = typeof known?.id === 'number' ? known.id : nextStravaActivityId - 1;
    const eventTime = String(Math.floor(Date.now() / 1000));
    sim.mailbox.push(
      type,
      { type, object_id: objectId, owner_id: sim.athlete.id, timestamp: eventTime },
      eventTime,
    );
  },
);

When('the athlete deauthorizes ridrs on Strava', async function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  await this.waitForIo(() => sim.mailbox.device !== undefined, 'the device to be registered');
  // Strava revokes the tokens; the relay drops what it held and seals a payload-free event.
  sim.validAccessToken = undefined;
  sim.validRefreshToken = undefined;
  sim.mailbox.events = [];
  const eventTime = String(Math.floor(Date.now() / 1000));
  sim.mailbox.push(
    'STRAVA_DEAUTHORIZED',
    { type: 'STRAVA_DEAUTHORIZED', timestamp: eventTime },
    eventTime,
  );
});

Then(
  'the Strava relay received {int} requests {string}',
  async function (this: RidrsWorld, expected: number, call: string) {
    const mailbox = simulatedStrava(this).mailbox;
    if (expected > 0) {
      await this.waitForIo(() => mailbox.count(call) >= expected, `${expected} × ${call}`);
    }
    await this.settle();
    assert.equal(mailbox.count(call), expected, `Relay requests: ${mailbox.requests.join(', ')}`);
  },
);

Then('the Strava relay holds {int} events', async function (this: RidrsWorld, expected: number) {
  const mailbox = simulatedStrava(this).mailbox;
  await this.waitForIo(() => mailbox.events.length === expected, `${expected} events at the relay`);
});

Then('the relay forgot the Strava device', async function (this: RidrsWorld) {
  const mailbox = simulatedStrava(this).mailbox;
  await this.waitForIo(() => mailbox.deleted, 'the device to be deleted at the relay');
  assert.equal(mailbox.device, undefined);
});

Then('no app file holds what was read from Strava', async function (this: RidrsWorld) {
  await this.waitForIo(
    () => !this.useMemoryStorage().files.has('training/strava-cache.json'),
    'the Strava cache to be removed',
  );
});

// ---- intervals.icu and Strava together --------------------------------------------------------

Given(
  'the ridrs plugins {string} together with the simulated intervals.icu and Strava',
  async function (this: RidrsWorld, pluginsCsv: string) {
    const intervals = await useSimulatedIntervalsIcu(this, splitCsv(pluginsCsv));
    uploadPolling.intervalMs = 0;
    const strava = new SimulatedStrava();
    stravaSimulations.set(this, strava);
    // One probe provides the capabilities to both planners: each request goes to its service.
    const isStrava = (url: string) => {
      const parsed = new URL(url);
      return parsed.hostname === 'www.strava.com' || parsed.pathname.startsWith('/strava/');
    };
    const behavior = this.getBehavior('simulated-intervals-icu');
    behavior.providedImplementations.set('net.http', {
      request: (request: Parameters<typeof strava.http.request>[0]) =>
        isStrava(request.url) ? strava.http.request(request) : intervals.http.request(request),
    });
    const store = (key: string) =>
      key.startsWith('strava') ? strava.secretStore : intervals.secretStore;
    behavior.providedImplementations.set('storage.secrets', {
      get: (key: string) => store(key).get(key),
      set: (key: string, value: string) => store(key).set(key, value),
      remove: (key: string) => store(key).remove(key),
    });
  },
);
