// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type ExportFit,
  exportFitEnsureService,
  exportFitState,
  recordingDeleteService,
  recordingRenameService,
} from '@ridrs/contracts';
import { fitPathFor } from '@ridrs/recording';
import type { RidrsWorld } from '../support/world.ts';
import { decodeFit } from './fit.steps.ts';
import { memoryFile, savedRides } from './recording.steps.ts';

const gates = new WeakMap<RidrsWorld, { waiting: boolean; release(): void }>();

// Only delay the exporter. Recording, screenshot and settings writes must still go through.
function interceptFit(world: RidrsWorld, before: () => Promise<void>) {
  const storage = world.memoryFiles;
  assert.ok(storage);
  const write = storage.write.bind(storage);
  storage.write = async (path, bytes) => {
    if (path.endsWith('.fit')) await before();
    return write(path, bytes);
  };
  return () => {
    storage.write = write;
  };
}

Given('the next FIT write waits for the rider', function (this: RidrsWorld) {
  let release = () => {};
  const wait = new Promise<void>((done) => {
    release = done;
  });
  const gate = { waiting: false, release };
  gates.set(this, gate);
  const restore = interceptFit(this, async () => {
    restore();
    gate.waiting = true;
    await wait;
  });
});

When('the FIT write is waiting', async function (this: RidrsWorld) {
  await this.waitForIo(() => gates.get(this)?.waiting === true, 'the FIT write to start');
});

When('I release the FIT write', async function (this: RidrsWorld) {
  gates.get(this)?.release();
  await this.settle();
});

Given('the disk refuses FIT files', function (this: RidrsWorld) {
  const release = interceptFit(this, async () => {
    throw new Error('Disk full');
  });
  gates.set(this, { waiting: false, release });
});

When('the disk accepts FIT files again', function (this: RidrsWorld) {
  gates.get(this)?.release();
});

function ride(world: RidrsWorld) {
  const saved = savedRides(world).at(-1);
  assert.ok(saved?.file);
  return { key: saved.sessionId, file: saved.file };
}

When('I rename the saved recording to {string}', async function (this: RidrsWorld, name: string) {
  await this.ensureHost().callService(recordingRenameService.id, { key: ride(this).key, name });
  await this.flushState();
  assert.equal(savedRides(this).at(-1)?.name, name);
});

When('I delete the saved recording', async function (this: RidrsWorld) {
  await this.ensureHost().callService(recordingDeleteService.id, { key: ride(this).key });
  await this.flushState();
});

function files(world: RidrsWorld) {
  assert.ok(world.memoryFiles);
  return [...world.memoryFiles.files.keys()].filter((file) => file.endsWith('.fit'));
}

Then(
  'the only FIT file and its published path match the renamed recording',
  async function (this: RidrsWorld) {
    const expected = fitPathFor(ride(this).file);
    await this.waitForIo(() => this.stateValues(exportFitState.id).length > 0, 'the FIT export');
    assert.deepEqual(
      this.stateValues<ExportFit>(exportFitState.id).map((fit) => fit.file),
      [expected],
    );
    assert.deepEqual(files(this), [expected]);
    decodeFit(memoryFile(this, expected));
  },
);

Then('no FIT file or published FIT path remains', async function (this: RidrsWorld) {
  await this.flushState();
  assert.deepEqual(files(this), []);
  // The initial export was ready before the rename. Its removal must be the last write.
  const history = this.stateOf(exportFitState.id);
  assert.equal(history.length, 2);
  assert.ok(history[0]?.value);
  assert.equal(history[1]?.value, undefined);
});

const requests = new WeakMap<RidrsWorld, Promise<unknown>>();

When('I request the FIT file for upload', async function (this: RidrsWorld) {
  requests.set(
    this,
    this.ensureHost().callService(exportFitEnsureService.id, { sessionId: ride(this).key }),
  );
  await this.flushState();
});

Then(
  'the upload request received that export without a duplicate write',
  async function (this: RidrsWorld) {
    assert.deepEqual(await requests.get(this), this.stateOf(exportFitState.id).at(-1)?.value);
    assert.ok(this.memoryFiles);
    const writes = [...this.memoryFiles.writes].filter(([file]) => file.endsWith('.fit'));
    assert.equal(writes.length, 2);
    for (const [, count] of writes) assert.equal(count, 1);
  },
);
