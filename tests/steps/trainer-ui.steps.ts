// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  bytesToHex,
  FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID,
  FTMS_SERVICE_UUID,
  type TrainerControl,
  type TrainerMode,
  type TrainerShiftingMode,
  type TrainerZwiftState,
  trainerControlChangedEvent,
} from '@ridrs/contracts';
import type { SimulatedPeripheral } from '@ridrs/testing';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/** How long "eventually" waits: the ui profile runs on real time. */
const EVENTUALLY = { timeout: 25_000, interval: 100 } as const;
const EVENTUALLY_STEP = { timeout: 30_000 } as const;

const FIXTURE = Symbol.for('ridrs.fixture.simulated-trainer');

interface SimulatedTrainerControl {
  readonly trainer: () => SimulatedPeripheral | undefined;
  press(button: string): void;
}

function fixture(): SimulatedTrainerControl {
  const control = (globalThis as Record<symbol, unknown>)[FIXTURE] as
    | SimulatedTrainerControl
    | undefined;
  assert.ok(control, 'Expected the simulated-trainer fixture to be running');
  return control;
}

/** What the fixture's trainer received on its control point, as hex. */
function written(): string[] {
  return (
    fixture()
      .trainer()
      ?.getWrites(FTMS_SERVICE_UUID, FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID)
      .map((w) => bytesToHex(w.data)) ?? []
  );
}

function ui(): HTMLElement {
  return document.body;
}

async function widget(kind: string): Promise<HTMLElement> {
  return within(ui()).findByTestId(`widget-${kind}`, {}, EVENTUALLY);
}

// ---- Device details ------------------------------------------------------------------------

Given(
  '{string} reported the control {string} of its trainer in the mode {string}',
  async function (this: RidrsWorld, pluginId: string, control: string, mode: string) {
    const ctx = this.ensureHost().getPluginContext(pluginId);
    assert.ok(ctx, `Expected the plugin "${pluginId}" to be running`);
    // A stand-in for the trainer's device plugin: what it reports enters as an input.
    ctx.inputs.accept(trainerControlChangedEvent, {
      deviceId: 'trainer-1',
      mode: mode as TrainerMode,
      control: control as TrainerControl,
      features: { simulation: true, targetPower: true },
      ...(mode === 'erg' ? { targetPower: 150 } : {}),
    });
    await this.settle();
  },
);

Given(
  '{string} reported the control {string} of its trainer in the mode {string} with the shifting chosen {string}, active {string} and Zwift {string}',
  async function (
    this: RidrsWorld,
    pluginId: string,
    control: string,
    mode: string,
    chosen: string,
    active: string,
    zwift: string,
  ) {
    const ctx = this.ensureHost().getPluginContext(pluginId);
    assert.ok(ctx, `Expected the plugin "${pluginId}" to be running`);
    ctx.inputs.accept(trainerControlChangedEvent, {
      deviceId: 'trainer-1',
      mode: mode as TrainerMode,
      control: control as TrainerControl,
      features: { simulation: true, targetPower: true },
      shifting: {
        chosen: chosen as TrainerShiftingMode,
        active: active as TrainerShiftingMode,
        zwift: zwift as TrainerZwiftState,
      },
    });
    await this.settle();
  },
);

Then('the freewheel status reads {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() => assert.equal(within(ui()).getByTestId('freewheel-status').textContent, text));
});

Given(
  '{string} reported the control {string} of its trainer in the mode {string} with the inertia compensation on',
  async function (this: RidrsWorld, pluginId: string, control: string, mode: string) {
    const ctx = this.ensureHost().getPluginContext(pluginId);
    assert.ok(ctx, `Expected the plugin "${pluginId}" to be running`);
    ctx.inputs.accept(trainerControlChangedEvent, {
      deviceId: 'trainer-1',
      mode: mode as TrainerMode,
      control: control as TrainerControl,
      features: { simulation: true, targetPower: true },
      compensation: { applies: true, active: true, acceleration: 0.6, added: 0.012 },
    });
    await this.settle();
  },
);

Then('the compensation status reads {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.equal(within(ui()).getByTestId('compensation-status').textContent, text),
  );
});

Then('the catch-up status reads {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() => assert.equal(within(ui()).getByTestId('catch-up-status').textContent, text));
});

Then('the shifting status reads {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() => assert.equal(within(ui()).getByTestId('shifting-status').textContent, text));
});

function facts(): Map<string, string> {
  const list = within(ui()).queryByTestId('device-details');
  const shown = new Map<string, string>();
  for (const term of list?.querySelectorAll('dt') ?? []) {
    shown.set(term.textContent ?? '', term.nextElementSibling?.textContent ?? '');
  }
  return shown;
}

Then(
  'the details show the fact {string} {string}',
  async function (this: RidrsWorld, term: string, value: string) {
    await waitFor(() => assert.equal(facts().get(term), value));
  },
);

Then('the details show no fact {string}', async function (this: RidrsWorld, term: string) {
  await within(ui()).findByTestId('details-card');
  assert.equal(facts().has(term), false);
});

// ---- The ride in the app -------------------------------------------------------------------

Then(
  'eventually the simulated trainer received a simulation command',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld) {
    await waitFor(() => assert.ok(written().some((w) => w.startsWith('11'))), EVENTUALLY);
  },
);

Then(
  'eventually the simulated trainer received a target power of {int} W',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld, watts: number) {
    const bytes = new Uint8Array(3);
    new DataView(bytes.buffer).setInt16(1, watts, true);
    bytes[0] = 0x05;
    await waitFor(() => assert.ok(written().includes(bytesToHex(bytes))), EVENTUALLY);
  },
);

Then(
  'eventually the simulated trainer received a simulation command after the target power',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const writes = written();
      const target = writes.findLastIndex((w) => w.startsWith('05'));
      assert.ok(target >= 0 && writes.slice(target + 1).some((w) => w.startsWith('11')));
    }, EVENTUALLY);
  },
);

When('the simulated controller presses {string}', function (this: RidrsWorld, button: string) {
  fixture().press(button);
});

Then(
  'eventually the virtual gear widget shows {string}',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld, gear: string) {
    const element = await widget('virtual-gear');
    await waitFor(
      () => assert.equal(within(element).getByTestId('value').textContent, gear),
      EVENTUALLY,
    );
  },
);

/** With a bicycle's drivetrain (ADR 0060): the gear as front × rear, the teeth below, no "of 24". */
Then(
  'eventually the virtual gear widget shows gear {string} in {string}',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld, gear: string, teeth: string) {
    const element = await widget('virtual-gear');
    await waitFor(() => {
      assert.equal(within(element).getByTestId('value').textContent, gear);
      assert.equal(within(element).getByTestId('teeth').textContent, teeth);
      assert.equal(within(element).queryByTestId('unit'), null);
      assert.ok(!element.textContent?.includes(' of '), element.textContent ?? '');
    }, EVENTUALLY);
  },
);

Then("the virtual gear widget's chainring takes no focus", async function (this: RidrsWorld) {
  const element = await widget('virtual-gear');
  await waitFor(() => {
    assert.equal(within(element).queryByRole('spinbutton', { name: 'Chainring' }), null);
    assert.ok(within(element).getByRole('spinbutton', { name: 'Sprocket' }));
  });
});

Then('the virtual gear widget has nothing to focus', async function (this: RidrsWorld) {
  const element = await widget('virtual-gear');
  await waitFor(() => {
    assert.equal(element.hasAttribute('tabindex'), false);
    assert.equal(element.querySelectorAll('[tabindex]').length, 0);
  });
});

Then('the virtual gear widget shows {string}', async function (this: RidrsWorld, gear: string) {
  const element = await widget('virtual-gear');
  await waitFor(() => assert.equal(within(element).getByTestId('value').textContent, gear));
});

Then('the ERG button is not in the HUD', async function (this: RidrsWorld) {
  const element = await widget('erg');
  const hud = this.uiViews[0]?.root.querySelector('[data-testid="slot-activity-hud"]');
  assert.ok(hud, 'Expected the HUD');
  assert.equal(hud.contains(element), false);
});

Then('the ERG button is on', async function (this: RidrsWorld) {
  const element = await widget('erg');
  await waitFor(() => {
    assert.equal(element.getAttribute('aria-pressed'), 'true');
    assert.equal(within(element).getByTestId('value').textContent, 'On');
  });
});

Then('the ERG button is off', async function (this: RidrsWorld) {
  const element = await widget('erg');
  await waitFor(() => {
    assert.equal(element.getAttribute('aria-pressed'), 'false');
    assert.equal(within(element).getByTestId('value').textContent, 'Off');
  });
});

Then(
  'eventually the target power widget shows {string}',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld, target: string) {
    const element = await widget('target-power');
    await waitFor(
      () => assert.equal(within(element).getByTestId('value').textContent, target),
      EVENTUALLY,
    );
  },
);

Then(
  'eventually the target power widget shows {string} as {string}',
  EVENTUALLY_STEP,
  async function (this: RidrsWorld, target: string, label: string) {
    const element = await widget('target-power');
    await waitFor(() => {
      assert.equal(within(element).getByTestId('value').textContent, target);
      assert.equal(within(element).getByTestId('label').textContent, label);
    }, EVENTUALLY);
  },
);

Then('the target power widget is not shown', async function (this: RidrsWorld) {
  await this.settle();
  assert.equal(document.querySelector('[data-testid="widget-target-power"]'), null);
});

Then('the virtual gear widget is not shown', async function (this: RidrsWorld) {
  await this.settle();
  assert.equal(document.querySelector('[data-testid="widget-virtual-gear"]'), null);
});
