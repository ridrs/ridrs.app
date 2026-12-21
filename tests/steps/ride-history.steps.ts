// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import { Decoder, Stream } from '@garmin/fitsdk';
import { worldPositionEvent } from '@ridrs/contracts';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { fixtureFilesSave } from '../fixtures/plugins/workout-export/fixture-files-save/index.ts';
import type { RidrsWorld } from '../support/world.ts';

Given('the ride history save dialog is installed', async function (this: RidrsWorld) {
  await this.writeProbePluginFolder({
    folder: 'save-dialog',
    id: 'save-dialog',
    types: ['storage'],
    services: { provides: ['files.save'] },
    module: '../fixtures/plugins/workout-export/fixture-files-save/index.ts',
  });
  const dialog = fixtureFilesSave();
  dialog.requests.length = 0;
  dialog.answer = true;
});

function analysis(world: RidrsWorld) {
  const view = world.uiViews[0];
  assert.ok(view);
  return within(view.root).getByTestId('ride-analysis');
}

Then(
  'the ride analysis shows four tracks with a shared cursor and a {int} second record of {int} W',
  async function (this: RidrsWorld, duration: number, power: number) {
    await waitFor(() => {
      const area = analysis(this);
      assert.equal(area.querySelectorAll('[data-track]').length, 4);
      assert.equal(within(area).queryByRole('img', { name: 'Recorded route' }), null);
      assert.equal(
        area.querySelector(`[data-record="${duration}"]`)?.getAttribute('data-watts'),
        String(power),
      );
      const cursor = within(area).getByRole('slider');
      fireEvent.change(cursor, { target: { value: '10' } });
      assert.equal(area.querySelectorAll('[data-track][data-second="10"]').length, 4);
    });
  },
);

When('the automatic FIT copy is missing', async function (this: RidrsWorld) {
  const storage = this.memoryFiles;
  assert.ok(storage);
  const fit = await waitFor(() => {
    const path = [...storage.files.keys()].find((key) => key.endsWith('.fit'));
    assert.ok(path);
    return path;
  });
  await storage.remove(fit);
});

Then('the saved FIT is a cycling activity with power {int} W', async (watts: number) => {
  await waitFor(() => assert.equal(fixtureFilesSave().requests.length, 1));
  const file = fixtureFilesSave().requests[0];
  assert.ok(file);
  assert.ok(file.fileName.endsWith('.fit'));
  const decoder = new Decoder(Stream.fromByteArray([...Buffer.from(file.data, 'base64')]));
  assert.ok(decoder.checkIntegrity());
  const { messages, errors } = decoder.read();
  assert.deepEqual(errors, []);
  assert.equal(messages.fileIdMesgs?.[0]?.type, 'activity');
  assert.equal(messages.sessionMesgs?.[0]?.sport, 'cycling');
  assert.ok(messages.recordMesgs?.some((record) => record.power === watts));
});

Then(
  'I can highlight the interval with target {int} W and actual {int} W',
  async function (this: RidrsWorld, target: number, actual: number) {
    await waitFor(() => {
      const row = analysis(this).querySelector('button[data-interval]');
      assert.ok(row);
      assert.ok(row.textContent?.includes(String(target)), row.textContent ?? '');
      assert.ok(row.textContent?.includes(String(actual)), row.textContent ?? '');
      if (row.getAttribute('aria-pressed') !== 'true') fireEvent.click(row);
      assert.equal(analysis(this).querySelectorAll('[data-track] [data-highlight]').length, 4);
    });
  },
);

When(
  'the landscape reports a position at {int} metres',
  async function (this: RidrsWorld, distance: number) {
    const ctx = this.ensureHost().getPluginContext('test-device');
    assert.ok(ctx);
    ctx.inputs.accept(worldPositionEvent, {
      distance,
      latitude: 48,
      longitude: 10 + distance / 75000,
    });
    await this.settle();
  },
);

Then(
  'the route marker follows the time cursor between recorded positions',
  async function (this: RidrsWorld) {
    const area = analysis(this);
    const slider = await within(area).findByRole('slider');
    const map = within(area).getByRole('img', { name: 'Recorded route' });
    const marker = () => map.querySelector('[data-position]')?.getAttribute('cx');
    fireEvent.change(slider, { target: { value: '5' } });
    const middle = await waitFor(() => {
      const x = marker();
      assert.ok(x);
      return Number(x);
    });
    fireEvent.change(slider, { target: { value: '1' } });
    await waitFor(() => assert.ok(Number(marker()) < middle));
    fireEvent.change(slider, { target: { value: '9' } });
    await waitFor(() => assert.ok(Number(marker()) > middle));
  },
);

Then(/^the route map is (expanded|compact)$/, function (this: RidrsWorld, size: string) {
  const button = within(analysis(this)).getByRole('button', {
    name: size === 'expanded' ? 'Shrink map' : 'Expand map',
  });
  assert.equal(button.getAttribute('aria-expanded'), String(size === 'expanded'));
});
