// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import {
  type HttpClient,
  type MusicSong,
  musicSongState,
  netHttpCapability,
} from '@ridrs/contracts';
import type { RidrsWorld } from '../support/world.ts';
import { useRealPlugins } from './devices-and-metrics.steps.ts';

Given('Tabata Songs has an HTTP provider for a single song', async function (this: RidrsWorld) {
  await useRealPlugins(this, ['music-tabata-songs']);
  const http: HttpClient = {
    async request({ method, url }) {
      assert.equal(method, 'GET');
      assert.equal(new URL(url).pathname, '/workouts/catalog.json');
      const song = {
        id: '-Fp_QascQmM',
        song: 'Run',
        durationSec: 249,
        rounds: 8,
        workSec: 20,
        restSec: 10,
      };
      return { status: 200, headers: {}, body: JSON.stringify({ videos: [song] }) };
    },
  };
  const id = 'test-workouts';
  this.getBehavior(id).providedImplementations.set(netHttpCapability.id, http);
  await this.writeProbePluginFolder({
    id,
    folder: id,
    types: ['transport'],
    provides: [netHttpCapability.id],
  });
});

Then('the Tabata song list is empty', function (this: RidrsWorld) {
  assert.equal(this.ensureHost().getState(musicSongState.id).size, 0);
});

Then(
  'the song {string} appears in the Tabata song list',
  async function (this: RidrsWorld, title: string) {
    const songs = () => this.ensureHost().getState(musicSongState.id);
    await this.waitForIo(() => songs().size === 1, 'the Tabata catalog');
    const song = songs().get('-Fp_QascQmM') as MusicSong | undefined;
    assert.equal(song?.title, title);
  },
);
