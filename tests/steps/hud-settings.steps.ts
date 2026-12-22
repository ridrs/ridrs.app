// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import type { HudSettings } from '@ridrs/contracts';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

function ui(world: RidrsWorld) {
  const view = world.uiViews[0];
  assert.ok(view);
  return within(view.root);
}

When(
  'I choose {string} for the HUD field {string}',
  async function (this: RidrsWorld, metric: string, name: string) {
    fireEvent.change(ui(this).getByRole('combobox', { name }), { target: { value: metric } });
    await this.settle();
  },
);

// React hands its transitions priorities from a ring of ten, so one quick pair of edits can pass by
// luck, depending on what ran before. Three edits a round shift the ring's end to every position.
Then(
  'choosing {string}, {string} and {string} in quick succession for the HUD field {string} settles on the last one, {int} times over',
  async function (
    this: RidrsWorld,
    first: string,
    second: string,
    last: string,
    name: string,
    rounds: number,
  ) {
    const field = () => ui(this).getByRole('combobox', { name }) as HTMLSelectElement;
    for (let round = 1; round <= rounds; round++) {
      for (const metric of [first, second, last]) {
        fireEvent.change(field(), { target: { value: metric } });
        // Every pending promise runs, so the choice is saved, but React has not caught up yet.
        await new Promise<void>((resolve) => process.nextTick(resolve));
        const saved = this.stateValues<HudSettings>('hud.settings').at(-1);
        assert.equal(saved?.fields[0], metric);
        assert.equal(field().value, metric);
      }
      for (let turn = 0; turn < 20; turn++) {
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(field().value, last, `Round ${round} brought an older choice back`);
      }
    }
  },
);

When(
  'I set the HUD scale {string} from {int} to {int}',
  async function (this: RidrsWorld, name: string, min: number, max: number) {
    const group = within(ui(this).getByRole('group', { name }));
    for (const [label, value] of Object.entries({ Min: min, Max: max })) {
      const input = group.getByRole('spinbutton', { name: label });
      fireEvent.focusIn(input);
      fireEvent.input(input, { target: { value: String(value) } });
      await this.settle();
      fireEvent.focusOut(input);
      await this.settle();
    }
  },
);

Then(
  'the HUD dial {string} spans {int} to {int}',
  async function (this: RidrsWorld, kind: string, min: number, max: number) {
    const dial = await ui(this).findByTestId(`gauge-${kind}`);
    await waitFor(() => {
      const ticks = [...dial.querySelectorAll('svg text:not([data-testid])')].map(
        (t) => t.textContent,
      );
      assert.ok(ticks.includes(String(min)) && ticks.includes(String(max)), ticks.join(', '));
      assert.equal(dial.dataset.min, String(min));
      assert.equal(dial.dataset.max, String(max));
    });
  },
);

Then('the HUD explains the invalid scale', async function (this: RidrsWorld) {
  assert.match((await ui(this).findByRole('alert')).textContent ?? '', /at least 10 apart/);
});

Then('the top HUD metric row is hidden', async function (this: RidrsWorld) {
  const panel = await ui(this).findByTestId('ride-facts');
  await waitFor(() => {
    assert.ok(!panel.querySelector('[data-hud-fields]'), 'Unexpected empty metric row');
    assert.ok(!panel.querySelector('[data-testid^="ride-"]'));
  });
});

Then('the HUD editor has {int} empty positions', function (this: RidrsWorld, count: number) {
  const panel = ui(this).getByRole('tabpanel', { name: 'HUD' });
  const fields = within(panel).getAllByRole('combobox') as HTMLSelectElement[];
  assert.deepEqual(
    fields.map((field) => field.value),
    Array(count).fill(''),
  );
});

Then('the top HUD positions are {string}', async function (this: RidrsWorld, expected: string) {
  const panel = await ui(this).findByTestId('ride-facts');
  await waitFor(() => {
    const row = panel.querySelector<HTMLElement>('[data-hud-fields]');
    assert.ok(row, 'Expected the metric row');
    const positions = [...row.children].map((cell) => {
      if (cell.getAttribute('aria-hidden') === 'true') {
        assert.equal(cell.textContent, '');
        return 'empty';
      }
      return cell.getAttribute('data-testid')?.replace(/^ride-/, '');
    });
    assert.deepEqual(positions, expected.split(', '));
  });
});

Then('the HUD fields read {string} in order', async function (this: RidrsWorld, expected: string) {
  const facts = await ui(this).findByTestId('ride-facts');
  await waitFor(() => {
    const values = [...facts.querySelectorAll('[data-testid^="ride-"]')].map((field) =>
      [...field.querySelectorAll('[data-testid="value"], [data-testid="unit"]')]
        .map((el) => el.textContent)
        .join(' '),
    );
    assert.deepEqual(values, expected.split(', '));
  });
});

Then(
  'the HUD shows ten individual steps without a progress ring',
  async function (this: RidrsWorld) {
    const list = await ui(this).findByTestId('workout-segments');
    await waitFor(() => {
      assert.equal(list.querySelectorAll('[data-entry="step"]').length, 10);
      assert.equal(list.querySelectorAll('[data-entry="repeat"]').length, 0);
      assert.ok(!ui(this).queryByTestId('workout-progress-ring'));
    });
  },
);

Then(
  'the HUD has active repeat headers {string} in order',
  async function (this: RidrsWorld, expected: string) {
    const list = await ui(this).findByTestId('workout-segments');
    await waitFor(() => {
      const headers = [...list.querySelectorAll('[data-entry="repeat"][data-state="active"]')];
      assert.deepEqual(
        headers.map((head) => head.textContent?.trim().replace(/\s+/g, ' ')),
        expected.split(', '),
      );
      assert.ok(list.querySelector('.wk-block .wk-block [data-testid="workout-step"]'));
    });
  },
);

Then(
  'the HUD preview contains the workout, central metrics, route and all three dials',
  async function (this: RidrsWorld) {
    const preview = within(await ui(this).findByTestId('hud-preview'));
    for (const id of [
      'widget-workout',
      'ride-facts',
      'current-segment',
      'workout-progress-ring',
      'route-map',
      'route-profile',
      'gauge-power',
      'gauge-heart-rate',
      'gauge-cadence',
      'gear',
      'widget-ftp-estimate',
    ]) {
      await preview.findByTestId(id);
    }
    assert.ok(
      preview.getByTestId('ride-facts').contains(preview.getByTestId('widget-ftp-estimate')),
    );
  },
);

Then(
  'the HUD preview shows two nested repeats and the countdown',
  async function (this: RidrsWorld) {
    const preview = await ui(this).findByTestId('hud-preview');
    await waitFor(() => {
      assert.ok(preview.querySelector('.wk-block .wk-block'));
      assert.ok(preview.querySelector('.wk-countdown')?.textContent);
    });
  },
);

Then('the HUD preview omits the ring and countdown', async function (this: RidrsWorld) {
  const preview = await ui(this).findByTestId('hud-preview');
  await waitFor(() => {
    assert.ok(!within(preview).queryByTestId('workout-progress-ring'));
    assert.ok(!preview.querySelector('.wk-countdown')?.textContent);
  });
});

Then('the heart rate dial marks LTHR at {int}', async function (this: RidrsWorld, bpm: number) {
  const heart = await ui(this).findByTestId('gauge-heart-rate');
  await waitFor(() =>
    assert.equal(within(heart).getByTestId('threshold-marker').dataset.value, String(bpm)),
  );
});

When('I select the HUD route distance {string}', async function (this: RidrsWorld, value: string) {
  fireEvent.change(ui(this).getByRole('combobox', { name: 'Route distance' }), {
    target: { value },
  });
  await this.settle();
});

Then('the HUD offers no button {string}', async function (this: RidrsWorld, name: string) {
  await waitFor(() => assert.ok(!ui(this).queryByRole('button', { name })));
});

Then('the heart rate dial has no LTHR marker', async function (this: RidrsWorld) {
  const heart = await ui(this).findByTestId('gauge-heart-rate');
  await waitFor(() => assert.ok(!within(heart).queryByTestId('threshold-marker')));
});

Then('the HUD map and profile have no distance readout', async function (this: RidrsWorld) {
  const box = within(await ui(this).findByTestId('route-box'));
  await waitFor(() => {
    assert.ok(box.getByTestId('route-map'));
    assert.ok(box.getByTestId('route-profile'));
    assert.ok(!box.queryByTestId('route-distance'));
  });
});

When(
  /^the saved HUD (predates route and LTHR settings|has both average markers disabled together)$/,
  async function (this: RidrsWorld, variant: string) {
    const value = {
      fields: ['cadence', 'time', 'power'],
      power: { min: null, max: null },
      heartRate: { min: null, max: null },
      cadence: { min: 70, max: 115 },
      ftpMarker: true,
      ftpDuringIntervals: false,
      averages: variant === 'predates route and LTHR settings',
      progressRing: true,
      countdown: true,
      repeatDepth: 1,
    };
    await this.settingsFiles.write(
      'config/user/ui-settings/hud.json',
      new TextEncoder().encode(JSON.stringify({ version: 1, value })),
    );
  },
);

Then(
  /^the HUD preview fills the (main|activity) backdrop outside the settings frame$/,
  async function (this: RidrsWorld, screen: string) {
    const backdrop = ui(this).getByTestId(`${screen}-dialog`);
    const preview = await within(backdrop).findByTestId('hud-preview');
    assert.ok(
      preview.parentElement === backdrop,
      'The sample must be a sibling of the dialog frame',
    );
    assert.ok(!preview.style.transform);
    assert.equal(
      preview.style.getPropertyValue('--ridrs-hud-inset-top'),
      'calc(var(--ridrs-title-bar, 0px) + 16px)',
    );
    assert.equal(preview.style.getPropertyValue('--ridrs-hud-inset-bottom'), '16px');
    assert.ok(!preview.querySelector('button, input, [tabindex="0"]'));
    assert.ok(backdrop.querySelector('.pv-dialog-frame [data-dialog-hud]'));
  },
);

When('I click the sample HUD element {string}', async function (this: RidrsWorld, id: string) {
  const preview = await ui(this).findByTestId('hud-preview');
  fireEvent.click(await within(preview).findByTestId(id));
  await this.settle();
});

Then('the HUD editor {string} is open', async function (this: RidrsWorld, name: string) {
  const button = ui(this).getByRole('button', { name: `Edit ${name}` });
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.ok(ui(this).getByRole('button', { name: 'Done' }));
});

Then('the HUD preview is gone', async function (this: RidrsWorld) {
  await waitFor(() => assert.ok(!ui(this).queryByTestId('hud-preview')));
});

Then('the HUD tab has focus', async function (this: RidrsWorld) {
  const tab = await ui(this).findByRole('tab', { name: 'HUD' });
  assert.ok(tab.ownerDocument.activeElement === tab, 'Return focus to the HUD tab');
});

Then(
  'the {string} settings tab is still selected',
  async function (this: RidrsWorld, name: string) {
    const tab = await ui(this).findByRole('tab', { name });
    assert.equal(tab.getAttribute('aria-selected'), 'true');
  },
);

Then('the HUD controls share the settings panel beside the menu', function (this: RidrsWorld) {
  const menu = ui(this).getByRole('navigation', { name: 'Settings' });
  const tab = within(menu).getByRole('tab', { name: 'HUD', selected: true });
  within(menu).getByRole('tab', { name: 'General' });
  within(menu).getByRole('tab', { name: 'Controller' });
  const panel = ui(this).getByRole('tabpanel', { name: 'HUD' });
  assert.equal(panel.id, tab.getAttribute('aria-controls'));
  assert.ok(menu.parentElement === panel.parentElement);
  assert.ok(panel.querySelector('[data-dialog-hud]'));
  within(panel).getByRole('button', { name: 'Edit Power' });
  within(panel).getByRole('button', { name: 'Reset HUD' });
  for (const input of ui(this).queryAllByRole('spinbutton')) assert.ok(panel.contains(input));
});
