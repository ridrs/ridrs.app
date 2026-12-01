// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import { type Bicycle, equipmentBicycleChangedEvent } from '@ridrs/contracts';
import {
  BICYCLE_DOCUMENT,
  type BicycleDocument,
  DEFAULT_BICYCLE,
  gearWithTeeth,
} from '../../plugins/ui-garage/bicycle.ts';
import type { RidrsWorld } from '../support/world.ts';

/** Gear 1 first: the largest sprocket. */
const SRAM_10_33 = [33, 28, 24, 21, 19, 17, 15, 14, 13, 12, 11, 10];

/**
 * Test drivetrains of brief 19: real teeth, chainrings smallest first, sprockets largest first;
 * the shift maps are chosen for the scenarios, not the groupsets' defaults.
 */
const TEST_DRIVETRAINS: Readonly<
  Record<string, (mode: string) => Omit<Bicycle['drivetrain'], 'startGear'>>
> = {
  'SRAM AXS 2 × 12, 48-35 / 10-33': (mode) =>
    ({
      id: 'test-sram-axs-2x12',
      chainrings: [35, 48],
      sprockets: SRAM_10_33,
      shifting: {
        system: 'sram-axs',
        mode,
        compensation: 1,
        paddleWindow: 75,
        // 35 × 33 … 35 × 17, then 48 × 21 … 48 × 10: every ratio higher than the one before.
        sequence: [
          ...[1, 2, 3, 4, 5, 6].map((rear) => ({ front: 1, rear })),
          ...[4, 5, 6, 7, 8, 9, 10, 11, 12].map((rear) => ({ front: 2, rear })),
        ],
      },
      multiShift: { startDelay: 400, interval: 275, maximum: { harder: null, easier: null } },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'SRAM AXS 1 × 13, 46 / 10-46': (mode) =>
    ({
      id: 'test-sram-axs-1x13',
      chainrings: [46],
      sprockets: [46, 38, 32, 28, 24, 21, 19, 17, 15, 13, 12, 11, 10],
      shifting: { system: 'sram-axs', mode, compensation: 1, paddleWindow: 75, sequence: [] },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'SRAM Eagle AXS 1 × 12, 30 / 10-52': (mode) =>
    ({
      id: 'test-sram-eagle-axs-1x12',
      chainrings: [30],
      sprockets: [52, 42, 36, 32, 28, 24, 21, 18, 16, 14, 12, 10],
      shifting: { system: 'sram-axs', mode, compensation: 1, paddleWindow: 75, sequence: [] },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'Shimano Di2 1 × 12, 40 / 10-45': (mode) =>
    ({
      id: 'test-shimano-di2-1x12',
      chainrings: [40],
      sprockets: [45, 40, 36, 32, 28, 24, 21, 18, 16, 14, 12, 10],
      shifting: {
        system: 'shimano-di2',
        mode,
        semiSynchroCompensation: 2,
        fullSynchro: { toLarge: { fromRear: 7, toRear: 5 }, toSmall: { fromRear: 2, toRear: 4 } },
      },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'Shimano Di2 2 × 12, 50-34 / 11-34': (mode) =>
    ({
      id: 'test-shimano-di2-2x12',
      chainrings: [34, 50],
      sprockets: [34, 30, 27, 24, 21, 19, 17, 15, 14, 13, 12, 11],
      shifting: {
        system: 'shimano-di2',
        mode,
        semiSynchroCompensation: 2,
        fullSynchro: { toLarge: { fromRear: 7, toRear: 5 }, toSmall: { fromRear: 2, toRear: 4 } },
      },
      multiShift: { startDelay: 500, interval: 300, maximum: { harder: null, easier: null } },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'Campagnolo Super Record Wireless 2 × 12, 48-32 / 10-29': (mode) =>
    ({
      id: 'test-campagnolo-srw-2x12',
      chainrings: [32, 48],
      sprockets: [29, 26, 23, 20, 18, 16, 15, 14, 13, 12, 11, 10],
      shifting: { system: 'campagnolo-wireless', mode },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'Campagnolo Ekar 1 × 13, 40 / 9-42': (mode) =>
    ({
      id: 'test-campagnolo-ekar-1x13',
      chainrings: [40],
      sprockets: [42, 36, 30, 25, 21, 18, 16, 14, 13, 12, 11, 10, 9],
      shifting: { system: 'campagnolo-mechanical', mode },
      multiShift: { startDelay: 250, interval: 120, maximum: { harder: 1, easier: 3 } },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
  'single-speed 48 × 17': () =>
    ({
      id: 'test-single-speed',
      chainrings: [48],
      sprockets: [17],
      shifting: { system: 'none' },
    }) as Omit<Bicycle['drivetrain'], 'startGear'>,
};

Given(
  'a bicycle with the drivetrain {string} in {string} mode starting in {int} × {int} was handed to the next ride',
  async function (
    this: RidrsWorld,
    name: string,
    mode: string,
    chainring: number,
    sprocket: number,
  ) {
    const of = TEST_DRIVETRAINS[name];
    assert.ok(of, `No test drivetrain "${name}"`);
    const drivetrain = of(mode);
    const front = drivetrain.chainrings.indexOf(chainring) + 1;
    const rear = drivetrain.sprockets.indexOf(sprocket) + 1;
    assert.ok(front > 0 && rear > 0, `"${name}" has no ${chainring} × ${sprocket}`);
    const bicycle = {
      name: 'Test bike',
      mass: 10,
      drivetrain: { ...drivetrain, startGear: { front, rear } },
    };
    this.ensureHost().publishEvent('ui-bridge', equipmentBicycleChangedEvent, bicycle as Bicycle);
    await this.settle();
  },
);

Then(
  /^there (?:was|were) (\d+) "([^"]+)" events? in the ride$/,
  function (this: RidrsWorld, count: string, type: string) {
    assert.equal(this.tapped.filter((e) => e.type === type).length, Number(count));
  },
);

async function keepInGarage(world: RidrsWorld, document: BicycleDocument): Promise<void> {
  const text = `${JSON.stringify({ version: BICYCLE_DOCUMENT.version, value: document })}\n`;
  await world.settingsFiles.write(
    `config/user/ui-garage/${BICYCLE_DOCUMENT.name}.json`,
    new TextEncoder().encode(text),
  );
}

Given(
  'the garage holds a bicycle with the groupset {string}, the chainrings {string} and the cassette {string}',
  async function (this: RidrsWorld, groupset: string, chainrings: string, cassette: string) {
    await keepInGarage(this, { ...DEFAULT_BICYCLE, groupset, chainrings, cassette });
  },
);

Given(
  'the garage holds a bicycle with the groupset {string}, the chainrings {string} and the cassette {string} in {string} mode starting in {int} × {int}',
  async function (
    this: RidrsWorld,
    groupset: string,
    chainrings: string,
    cassette: string,
    mode: string,
    chainring: number,
    sprocket: number,
  ) {
    const document = {
      ...DEFAULT_BICYCLE,
      groupset,
      chainrings,
      cassette,
      shiftMode: mode as BicycleDocument['shiftMode'],
    };
    const startGear = gearWithTeeth(document, chainring, sprocket);
    assert.ok(startGear, `"${groupset}" has no ${chainring} × ${sprocket}`);
    await keepInGarage(this, { ...document, startGear });
  },
);

/** Runs the check until it holds, letting the host settle between tries (with and without a DOM). */
async function eventually(world: RidrsWorld, check: () => void): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    await world.settle();
    try {
      check();
      return;
    } catch (error) {
      if (attempt >= 20) {
        throw error;
      }
    }
  }
}

function handedBicycle(world: RidrsWorld): Bicycle {
  const bicycle = world.tapped
    .filter((e) => e.type === equipmentBicycleChangedEvent.id)
    .map((e) => e.payload as Bicycle)
    .at(-1);
  assert.ok(bicycle, 'Expected an "equipment.bicycle-changed" event');
  return bicycle;
}

const teethIn = (text: string) => text.split(' ').map(Number);

Then(
  'the bicycle handed to the next ride has the groupset {string}, the chainrings {string} and the sprockets {string}',
  async function (this: RidrsWorld, groupset: string, chainrings: string, sprockets: string) {
    await eventually(this, () => {
      const drivetrain = handedBicycle(this).drivetrain;
      assert.deepEqual(
        { id: drivetrain.id, chainrings: drivetrain.chainrings, sprockets: drivetrain.sprockets },
        { id: groupset, chainrings: teethIn(chainrings), sprockets: teethIn(sprockets) },
      );
    });
  },
);

Then(
  'the bicycle handed to the next ride shifts in {string} mode',
  function (this: RidrsWorld, mode: string) {
    const { shifting } = handedBicycle(this).drivetrain;
    assert.equal('mode' in shifting ? shifting.mode : undefined, mode);
  },
);

Then(
  'the bicycle handed to the next ride starts in {int} × {int}',
  async function (this: RidrsWorld, chainring: number, sprocket: number) {
    await eventually(this, () => {
      const { chainrings, sprockets, startGear } = handedBicycle(this).drivetrain;
      assert.deepEqual(
        { chainring: chainrings[startGear.front - 1], sprocket: sprockets[startGear.rear - 1] },
        { chainring, sprocket },
      );
    });
  },
);
