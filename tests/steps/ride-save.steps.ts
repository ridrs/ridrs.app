// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { waitFor } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { decodeFit, runHeadless } from './fit.steps.ts';

function dataDir(world: RidrsWorld): string {
  assert.ok(world.dataDir, 'Expected a data directory');
  return world.dataDir;
}

/**
 * The newest saved file with `extension` in the app's data directory: `.ridrs` for the recording,
 * `.fit` for its FIT file. The main screen names no saved files (ADR 0125).
 */
function savedFile(world: RidrsWorld, extension: '.ridrs' | '.fit'): string {
  const dir = join(dataDir(world), 'recordings');
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(extension));
  } catch {
    // Not there yet: nothing saved.
  }
  const newest = names
    .map((name) => ({ file: join(dir, name), at: statSync(join(dir, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)[0];
  assert.ok(newest, `No ${extension} file was saved`);
  return newest.file;
}

Given(
  'the app stores its files in a fresh temporary data directory',
  async function (this: RidrsWorld) {
    this.dataDir = await mkdtemp(join(tmpdir(), 'ridrs-data-'));
    this.setEnv('RIDRS_DATA_DIR', this.dataDir);
    // Files in a directory of this machine: the Node provider, not the app container's.
    this.headlessDisabled.push('storage-files-tauri');
  },
);

When('{int} seconds pass in real time', async function (this: RidrsWorld, seconds: number) {
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
});

Then('eventually a recording file and a FIT file are saved', async function (this: RidrsWorld) {
  await waitFor(
    () => {
      savedFile(this, '.ridrs');
      savedFile(this, '.fit');
    },
    { timeout: 10_000 },
  );
});

Then(
  'the saved FIT file is valid according to the official FIT SDK',
  async function (this: RidrsWorld) {
    decodeFit(new Uint8Array(await readFile(savedFile(this, '.fit'))));
  },
);

Then(
  'the saved FIT file has at least {int} records with a power of {int} W',
  async function (this: RidrsWorld, count: number, power: number) {
    const messages = decodeFit(new Uint8Array(await readFile(savedFile(this, '.fit'))));
    const records = (messages.recordMesgs ?? []).filter((r) => r.power === power);
    assert.ok(records.length >= count, `${records.length} records with ${power} W`);
  },
);

When('I run {string} on the saved recording', async function (this: RidrsWorld, command: string) {
  const [program, group, subcommand] = command.split(' ');
  assert.equal(`${program} ${group}`, 'ridrs-headless recording');
  assert.ok(subcommand);
  this.cliResult = await runHeadless(['recording', subcommand, savedFile(this, '.ridrs')]);
});

Then(
  'the command exits with {int} and reports {string}',
  function (this: RidrsWorld, code: number, text: string) {
    assert.ok(this.cliResult, 'Expected a command to have run');
    assert.equal(this.cliResult.exitCode, code, this.cliResult.stdout + this.cliResult.stderr);
    assert.match(this.cliResult.stdout, new RegExp(`^${text}$`, 'm'));
  },
);

Then(
  'the command exits with {int} and lists the plugin {string}',
  function (this: RidrsWorld, code: number, pluginId: string) {
    assert.ok(this.cliResult, 'Expected a command to have run');
    assert.equal(this.cliResult.exitCode, code, this.cliResult.stdout + this.cliResult.stderr);
    assert.match(this.cliResult.stdout, new RegExp(`^ {2}${pluginId} `, 'm'));
  },
);
