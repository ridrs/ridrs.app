// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { type DataTable, Given, Then, When } from '@cucumber/cucumber';
import { exportFitState, linkIdOf, recordingRideState } from '@ridrs/contracts';
import { pacing, socketConfig } from '@ridrs/remote-provider';
import { waitFor } from '@testing-library/dom';
import { uploadPolling } from '../../plugins/planner-strava/index.ts';
import { DEFAULT_STRAVA_SCOPES, SimulatedStrava } from '../support/simulated-strava.ts';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv, useRealPlugins } from './devices-and-metrics.steps.ts';
import { rideFiles } from './training.steps.ts';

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
