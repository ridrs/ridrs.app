// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type ActivityEquipmentPayload,
  activityEquipmentEvent,
  type Bicycle,
  type DrivetrainGearChangedPayload,
  drivetrainGearChangedEvent,
  drivetrainShiftRequestedEvent,
  equipmentBicycleChangedEvent,
  type PhysicsState,
  physicsStateEvent,
  type ShiftMode,
} from '@ridrs/contracts';
import {
  BICYCLE_DOCUMENT,
  type BicycleDocument,
  DEFAULT_BICYCLE,
  gearWithTeeth,
  resolveBicycle,
} from '../../plugins/ui-garage/bicycle.ts';
import type { RidrsWorld } from '../support/world.ts';

const DOCUMENT_PATH = `config/user/ui-garage/${BICYCLE_DOCUMENT.name}.json`;

function startGear(chainring: number, sprocket: number): BicycleDocument['startGear'] {
  const gear = gearWithTeeth(DEFAULT_BICYCLE, chainring, sprocket);
  assert.ok(gear, `The drivetrain has no ${chainring} × ${sprocket}`);
  return gear;
}

async function keep(
  world: RidrsWorld,
  document: unknown,
  version: number = BICYCLE_DOCUMENT.version,
): Promise<void> {
  const text = `${JSON.stringify({ version, value: document })}\n`;
  await world.settingsFiles.write(DOCUMENT_PATH, new TextEncoder().encode(text));
}

async function kept(world: RidrsWorld): Promise<BicycleDocument> {
  const entries = await world.settingsFiles.list('config/user/ui-garage');
  if (!entries.some((entry) => entry.path === DOCUMENT_PATH)) {
    return DEFAULT_BICYCLE;
  }
  const bytes = await world.settingsFiles.read(DOCUMENT_PATH);
  return (JSON.parse(new TextDecoder().decode(bytes)) as { value: BicycleDocument }).value;
}

Given('the garage holds a bicycle of {float} kg', async function (this: RidrsWorld, mass: number) {
  await keep(this, { ...DEFAULT_BICYCLE, mass });
});

Given(
  'the garage holds a bicycle of {float} kg in {string} mode starting in {int} × {int}',
  async function (
    this: RidrsWorld,
    mass: number,
    mode: string,
    chainring: number,
    sprocket: number,
  ) {
    await keep(this, {
      ...DEFAULT_BICYCLE,
      mass,
      shiftMode: mode as ShiftMode,
      startGear: startGear(chainring, sprocket),
    });
  },
);

/** The document as the garage kept it before it offered groupsets: version 1, one specification id. */
Given(
  'the garage kept a bicycle of {float} kg in {string} mode with the drivetrain {string} before it offered groupsets',
  async function (this: RidrsWorld, mass: number, mode: string, drivetrain: string) {
    await keep(
      this,
      { name: 'My bike', mass, drivetrain, shiftMode: mode, startGear: { front: 1, rear: 7 } },
      1,
    );
  },
);

/**
 * The bicycle as the garage handed it over before drivetrains named their shifting system (ADR
 * 0060): a Di2 shift map without `system`. Written out here, so it keeps that shape whatever the
 * garage hands over now; recordings made since ADR 0060 carry it.
 */
Given(
  'a bicycle of {float} kg in {string} mode starting in {int} × {int} was handed to the next ride as it was before drivetrains named their shifting system',
  async function (
    this: RidrsWorld,
    mass: number,
    mode: string,
    chainring: number,
    sprocket: number,
  ) {
    const chainrings = [34, 50];
    const sprockets = [34, 30, 27, 24, 21, 19, 17, 15, 14, 13, 12, 11];
    const front = chainrings.indexOf(chainring) + 1;
    const rear = sprockets.indexOf(sprocket) + 1;
    assert.ok(front > 0 && rear > 0, `The drivetrain has no ${chainring} × ${sprocket}`);
    const bicycle = {
      name: 'My bike',
      mass,
      drivetrain: {
        id: 'shimano-di2-2x12-50-34-11-34',
        chainrings,
        sprockets,
        shifting: {
          mode,
          semiSynchroCompensation: 2,
          fullSynchro: { toLarge: { fromRear: 7, toRear: 5 }, toSmall: { fromRear: 2, toRear: 4 } },
        },
        startGear: { front, rear },
      },
    } as unknown as Bicycle;
    this.ensureHost().publishEvent('ui-bridge', equipmentBicycleChangedEvent, bicycle);
    await this.settle();
  },
);

Then(
  'the bicycle handed to the next ride has the groupset {string}, the chainrings {int} to {int} and the cassette {int} to {int} in {string} mode',
  async function (
    this: RidrsWorld,
    groupset: string,
    smallestRing: number,
    largestRing: number,
    smallestSprocket: number,
    largestSprocket: number,
    mode: string,
  ) {
    await this.settle();
    const bicycle = payloads<Bicycle>(this, equipmentBicycleChangedEvent.id).at(-1);
    assert.ok(bicycle, 'Expected an "equipment.bicycle-changed" event');
    const { id, chainrings, sprockets, shifting } = bicycle.drivetrain;
    assert.deepEqual(
      {
        id,
        chainrings: [Math.min(...chainrings), Math.max(...chainrings)],
        sprockets: [Math.min(...sprockets), Math.max(...sprockets)],
        mode: 'mode' in shifting ? shifting.mode : undefined,
      },
      {
        id: groupset,
        chainrings: [smallestRing, largestRing],
        sprockets: [smallestSprocket, largestSprocket],
        mode,
      },
    );
  },
);

/** As the garage screen does it: keep the document, then hand the bicycle to the next ride. */
When(
  'the rider changes the bicycle in the garage to {float} kg in {string} mode',
  async function (this: RidrsWorld, mass: number, mode: string) {
    const document = { ...(await kept(this)), mass, shiftMode: mode as ShiftMode };
    await keep(this, document);
    this.ensureHost().publishEvent(
      'ui-bridge',
      equipmentBicycleChangedEvent,
      resolveBicycle(document),
    );
    await this.settle();
  },
);

Then(
  'the garage keeps the start gear {int} × {int}',
  async function (this: RidrsWorld, chainring: number, sprocket: number) {
    await this.settle();
    assert.deepEqual((await kept(this)).startGear, startGear(chainring, sprocket));
  },
);

When(
  'the rider asks for a harder gear on the {string} derailleur in the activity screen',
  async function (this: RidrsWorld, derailleur: string) {
    this.ensureHost().publishEvent('ui-bridge', drivetrainShiftRequestedEvent, {
      change: 'up',
      derailleur: derailleur as 'front' | 'rear',
    });
    await this.settle();
  },
);

function payloads<T>(world: RidrsWorld, type: string): T[] {
  return world.tapped.filter((e) => e.type === type).map((e) => e.payload as T);
}

Then('the ride froze a bicycle of {float} kg', function (this: RidrsWorld, mass: number) {
  const frozen = payloads<ActivityEquipmentPayload>(this, activityEquipmentEvent.id).at(-1);
  assert.ok(frozen, 'Expected an "activity.equipment" event');
  assert.equal(frozen.bicycle.mass, mass);
});

Then('the ride froze no bicycle', function (this: RidrsWorld) {
  assert.deepEqual(payloads(this, activityEquipmentEvent.id), []);
});

Then(
  'the latest physics state carries a total mass of {float} kg',
  function (this: RidrsWorld, mass: number) {
    const state = payloads<PhysicsState>(this, physicsStateEvent.id).at(-1);
    assert.ok(state, 'Expected a "physics.state" event');
    assert.equal(state.mass, mass);
  },
);

Then(
  'the latest "drivetrain.gear-changed" event shows {int} × {int}',
  function (this: RidrsWorld, chainring: number, sprocket: number) {
    const latest = payloads<DrivetrainGearChangedPayload>(this, drivetrainGearChangedEvent.id).at(
      -1,
    );
    assert.ok(latest, 'Expected a "drivetrain.gear-changed" event');
    assert.deepEqual(
      { chainring: latest.chainring, sprocket: latest.sprocket },
      { chainring, sprocket },
    );
  },
);
