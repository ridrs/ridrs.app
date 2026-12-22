// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type HttpClient,
  type TrainingAccount,
  trainingAccountState,
  trainingConnectService,
  trainingDisconnectService,
  trainingUploadService,
  trainingUploadState,
} from '@ridrs/contracts';
import { readRecording } from '@ridrs/recording';
import type { RidrsWorld } from '../support/world.ts';
import { memoryFile, savedRides } from './recording.steps.ts';
import { simulatedStrava } from './strava.steps.ts';
import { simulatedIntervalsIcu } from './training.steps.ts';

const held = new WeakMap<RidrsWorld, { pending: boolean; release(): void }>();
function latest(world: RidrsWorld, service: string) {
  return world
    .stateOf(trainingAccountState.id)
    .filter((w) => w.key === service)
    .at(-1)?.value as TrainingAccount | undefined;
}
function gate(world: RidrsWorld) {
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entry = { pending: false, release };
  held.set(world, entry);
  return async () => {
    entry.pending = true;
    await wait;
  };
}

Given(
  '{string} holds the next {string} reply',
  function (this: RidrsWorld, service: string, kind: string) {
    const http: HttpClient =
      service === 'strava' ? simulatedStrava(this).http : simulatedIntervalsIcu(this).http;
    const send = http.request;
    const delay = gate(this);
    http.request = async (request) => {
      const response = await send(request);
      if (
        kind === 'sign-in'
          ? new URL(request.url).pathname.endsWith('/oauth/token')
          : kind === 'calendar'
            ? new URL(request.url).pathname.endsWith('/events')
            : request.method === 'POST' &&
              /\/(uploads|activities)$/.test(new URL(request.url).pathname)
      ) {
        http.request = send;
        await delay();
      }
      return response;
    };
  },
);
When('I upload a test file to {string}', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(() => latest(this, key)?.state === 'connected', 'a connected provider');
  assert.ok(this.memoryFiles);
  const file = 'recordings/ride.fit';
  await this.memoryFiles.write(file, new Uint8Array([1, 2, 3]));
  await this.ensureHost().callService(trainingUploadService.id, {
    key,
    sessionId: 'old-session',
    file,
  });
});
When(
  'I disconnect {string} while the reply is pending',
  async function (this: RidrsWorld, key: string) {
    await this.waitForIo(() => !!held.get(this)?.pending, 'a held reply');
    await this.ensureHost().callService(trainingDisconnectService.id, { key });
    await this.waitForIo(
      () => latest(this, key)?.state === 'disconnected',
      'local disconnect before releasing the reply',
    );
  },
);
When('I start connecting {string} again', async function (this: RidrsWorld, key: string) {
  await this.ensureHost().callService(trainingConnectService.id, { key });
});
async function releaseReply(world: RidrsWorld, key: string) {
  await world.waitForIo(() => latest(world, key)?.state === 'connected', 'the next account');
  await world.flushState();
  const count = world.stateWrites.length;
  held.get(world)?.release();
  await world.flushState();
  await world.flushState();
  assert.deepEqual(
    world.stateWrites
      .slice(count)
      .filter((w) => w.key === key || w.topic === trainingUploadState.id),
    [],
  );
}
Then(
  '{string} shows the new rider even after the old reply arrives',
  async function (this: RidrsWorld, key: string) {
    await releaseReply(this, key);
    assert.equal(latest(this, key)?.athleteName, 'New Rider');
    const bytes = this.memoryFiles?.files.get('training/intervals-icu-plan.json');
    assert.equal(JSON.parse(new TextDecoder().decode(bytes)).athlete.name, 'New Rider');
  },
);
Then('{string} ignores the old upload reply', async function (this: RidrsWorld, key: string) {
  await releaseReply(this, key);
  assert.equal(this.stateOf(trainingUploadState.id).at(-1)?.value, undefined);
});

Given('the first Strava upload status reply is lost', function (this: RidrsWorld) {
  const http = simulatedStrava(this).http;
  const send = http.request;
  http.request = async (req) => {
    const response = await send(req);
    if (req.method === 'GET' && req.url.includes('/uploads/')) {
      http.request = send;
      throw new Error('ECONNRESET');
    }
    return response;
  };
});
Given('intervals.icu stores the ride but loses the reply', function (this: RidrsWorld) {
  const sim = simulatedIntervalsIcu(this);
  const send = sim.http.request;
  sim.http.request = async (req) => {
    const response = await send(req);
    if (req.method === 'POST' && req.url.includes('/activities?')) {
      sim.http.request = send;
      sim.activities.push({
        start_date_local: '2026-11-04T08:00:00',
        external_id: sim.uploads.at(-1)?.externalId,
      });
      throw new Error('ECONNRESET');
    }
    return response;
  };
});
Given('the data screenshot cannot be written', function (this: RidrsWorld) {
  const storage = this.memoryFiles;
  assert.ok(storage);
  const write = storage.write.bind(storage);
  storage.write = async (file, bytes) => {
    if (file.endsWith('-data.jpg')) {
      storage.write = write;
      throw new Error('Disk full');
    }
    return write(file, bytes);
  };
});
Given('the next recording rename is delayed', function (this: RidrsWorld) {
  const storage = this.memoryFiles;
  assert.ok(storage);
  const write = storage.write.bind(storage);
  const delay = gate(this);
  storage.write = async (file, bytes) => {
    if (file.endsWith('Morning Spin.ridrs')) {
      await delay();
    }
    return write(file, bytes);
  };
});
When('the recording rename finishes', async function (this: RidrsWorld) {
  await this.waitForIo(() => !!held.get(this)?.pending, 'a delayed rename');
  held.get(this)?.release();
  await this.flushState();
});
Given('the disk refuses the next recording {word}', function (this: RidrsWorld, operation: string) {
  const storage = this.memoryFiles;
  assert.ok(storage);
  const write = storage.write.bind(storage);
  const remove = storage.remove.bind(storage);
  if (operation === 'delete') {
    storage.remove = async (file) => {
      if (file.endsWith('.ridrs')) {
        storage.remove = remove;
        throw new Error('Read only');
      }
      return remove(file);
    };
  } else {
    storage.write = async (file, bytes) => {
      if (file.endsWith('.ridrs')) {
        storage.write = write;
        throw new Error('Disk full');
      }
      return write(file, bytes);
    };
  }
});

Given('the first ride screenshot cannot be removed once', function (this: RidrsWorld) {
  const storage = this.memoryFiles;
  assert.ok(storage);
  const remove = storage.remove.bind(storage);
  let first = true;
  storage.remove = async (file) => {
    if (first && file.includes('-screenshot_')) {
      first = false;
      throw new Error('Read only');
    }
    return remove(file);
  };
});
Then('the data screenshot was written only once', function (this: RidrsWorld) {
  assert.ok(this.memoryFiles);
  const counts = [...this.memoryFiles.writes]
    .filter(([file]) => file.endsWith('-data.jpg'))
    .map(([, count]) => count);
  assert.deepEqual(counts, [1]);
});

Given('Strava stores the ride but loses the initial upload reply', function (this: RidrsWorld) {
  const sim = simulatedStrava(this);
  const send = sim.http.request;
  sim.http.request = async (req) => {
    const response = await send(req);
    if (req.method === 'POST' && req.url.endsWith('/uploads')) {
      sim.http.request = send;
      sim.activities.push({
        id: 271,
        sport_type: 'VirtualRide',
        start_date: '2026-11-04T07:00:00Z',
        start_date_local: '2026-11-04T08:00:00Z',
        external_id: sim.uploads.at(-1)?.externalId,
      });
      throw new Error('ECONNRESET');
    }
    return response;
  };
});

Given('the first ride seal waits and fails', function (this: RidrsWorld) {
  const storage = this.memoryFiles;
  assert.ok(storage);
  const write = storage.write.bind(storage);
  const delay = gate(this);
  storage.write = async (file, bytes) => {
    if (file.endsWith('.ridrs')) {
      await delay();
      throw new Error('Disk full');
    }
    return write(file, bytes);
  };
});
When('the held ride seal fails', async function (this: RidrsWorld) {
  await this.waitForIo(() => !!held.get(this)?.pending, 'a held recording');
  held.get(this)?.release();
  await this.flushState();
});

Then(
  '{string} stays disconnected when the sign-in reply arrives',
  async function (this: RidrsWorld, key: string) {
    held.get(this)?.release();
    await this.flushState();
    await this.flushState();
    assert.equal(latest(this, key)?.state, 'disconnected');
  },
);

Then(
  'the local recording opens with a complete footer for this session',
  async function (this: RidrsWorld) {
    const ride = savedRides(this).at(-1);
    assert.ok(ride?.file);
    const recording = await readRecording(memoryFile(this, ride.file));
    assert.equal(recording.header.sessionId, ride.sessionId);
    assert.equal(recording.footer?.status, 'complete');
  },
);
