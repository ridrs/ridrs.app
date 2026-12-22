// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityEquipmentEvent,
  activityStateChangedEvent,
  type ControllerButton,
  configSnapshotCapability,
  controllerButtonsChangedEvent,
  type Drivetrain,
  definePlugin,
  drivetrainGearChangedEvent,
  drivetrainShiftRequestedEvent,
  drivetrainVirtualGearCapability,
  type JsonValue,
  type PluginContext,
  type TemporalSeriesWriter,
  trainerTargetPowerEvent,
  workoutHaltChangedEvent,
} from '@ridrs/contracts';
import { Controls } from './controls.ts';
import {
  drivetrainRatios,
  type GearPosition,
  ratioAt,
  type Shift,
  shiftDrivetrain,
  teethAt,
} from './drivetrain.ts';
import { GEAR_DEFAULTS, gearRatios, shifted, shiftOf } from './gears.ts';

const DEFAULT_RATIOS = gearRatios();

interface Gears {
  readonly writer: TemporalSeriesWriter;
  /** The bicycle's drivetrain frozen for the ride; the 24 virtual gears of ADR 0055 without one. */
  drivetrain?: Drivetrain;
  ratios: readonly number[];
  /** Without a drivetrain: the virtual gear, 1 … 24. */
  gear: number;
  /** With a drivetrain: the chainring and the sprocket. */
  position: GearPosition;
}

const states = new WeakMap<PluginContext['instance'], { current?: Gears }>();

/** Writes the gear's ratio to the series and tells the HUD, in the turn of the shift. */
function writeRatio(ctx: PluginContext, gears: Gears, ratio: number): void {
  const now = ctx.clock.now();
  const measurement = { value: ratio, measuredAt: now, receivedAt: now, sourceId: ctx.manifest.id };
  if (gears.writer.record(measurement) === 'late') {
    // A second shift within the same millisecond: the gear is a state, the last one counts.
    gears.writer.reset();
    gears.writer.record(measurement);
  }
}

function setGear(ctx: PluginContext, gears: Gears, gear: number): void {
  gears.gear = gear;
  const ratio = gears.ratios[gear - 1] ?? 1;
  writeRatio(ctx, gears, ratio);
  ctx.events.publish(drivetrainGearChangedEvent, {
    index: gear,
    ratio,
    count: gears.ratios.length,
  });
}

function setPosition(
  ctx: PluginContext,
  gears: Gears,
  drivetrain: Drivetrain,
  position: GearPosition,
): void {
  gears.position = position;
  const ratio = ratioAt(drivetrain, position);
  writeRatio(ctx, gears, ratio);
  ctx.events.publish(drivetrainGearChangedEvent, {
    index: gears.ratios.indexOf(ratio) + 1,
    ratio,
    count: gears.ratios.length,
    ...teethAt(drivetrain, position),
    front: position.front,
    rear: position.rear,
  });
}

/**
 * Virtual gears, independent of the trainer protocol. With the bicycle frozen for the ride
 * (`activity.equipment`, ADR 0060) they are its drivetrain, shifted as its groupset shifts (brief
 * 19): Di2 and Campagnolo with two chainrings take the left buttons as the front control and the
 * right ones as the rear; one chainring takes both as the rear; SRAM AXS takes each side as a
 * paddle and shifts when the paddles are let go (both together switch the chainring); a
 * single-speed does not shift. A shift the rider asks for in the activity screen names its
 * derailleur (the rear without one). Without a bicycle they are the 24 virtual gears of ADR 0055:
 * any shift button shifts one gear. A press shifts once, holding shifts nothing more. The ratio is
 * a temporal series that never goes stale; the physics reads it at its steps, the HUD hears
 * `drivetrain.gear-changed`. Every ride starts in its start gear; a resumed one keeps its gear.
 */
export default definePlugin({
  initialize(ctx) {
    const state: { current?: Gears } = {};
    states.set(ctx.instance, state);
    ctx.capabilities.provide(drivetrainVirtualGearCapability, {
      realRatio: GEAR_DEFAULTS.chainring / GEAR_DEFAULTS.cog,
      get ratios() {
        return state.current?.ratios ?? DEFAULT_RATIOS;
      },
    });
    ctx.capabilities.provide(configSnapshotCapability, {
      section: ctx.manifest.id,
      snapshot: (): JsonValue =>
        state.current?.drivetrain
          ? {
              chainring: GEAR_DEFAULTS.chainring,
              cog: GEAR_DEFAULTS.cog,
              drivetrain: JSON.parse(JSON.stringify(state.current.drivetrain)) as JsonValue,
              ratios: [...state.current.ratios],
            }
          : { ...GEAR_DEFAULTS, ratios: [...DEFAULT_RATIOS] },
    });
  },

  start(ctx) {
    const state = states.get(ctx.instance);
    if (!state) throw new Error('Virtual gears were not initialized');
    const gears: Gears = {
      writer: ctx.temporal.writer(drivetrainVirtualGearCapability, {
        strategy: 'hold',
        stale: 'never',
      }),
      ratios: DEFAULT_RATIOS,
      gear: GEAR_DEFAULTS.startGear,
      position: { front: 1, rear: 1 },
    };
    state.current = gears;
    // An ERG target or a halted workout: the gear is hidden and stays.
    let target: number | null = null;
    let halted = false;
    const ergActive = () => target !== null || halted;

    /** A shift of the bicycle's drivetrain; one gear of the 24 virtual ones without a bicycle. */
    const shift = (asked: Shift | undefined): void => {
      const drivetrain = gears.drivetrain;
      // In ERG (and while a workout halts itself) the HUD hides the gear: shifts would be invisible.
      if (!asked || ergActive()) {
        return;
      }
      if (drivetrain) {
        const next = shiftDrivetrain(drivetrain, gears.position, asked);
        if (next !== gears.position) {
          setPosition(ctx, gears, drivetrain, next);
        }
        return;
      }
      if (asked.direction === 'toggle') {
        return;
      }
      const gear = shifted(gears.gear, asked.direction === 'harder' ? 1 : -1, gears.ratios.length);
      if (gear !== gears.gear) {
        setGear(ctx, gears, gear);
      }
    };

    // The bicycle frozen for a session; it arrives right before the session runs.
    let frozen: { readonly sessionId: string; readonly drivetrain: Drivetrain } | undefined;
    ctx.events.subscribe(activityEquipmentEvent, ({ payload }) => {
      frozen = { sessionId: payload.sessionId, drivetrain: payload.bicycle.drivetrain };
    });

    // The groupset's controls: presses, the AXS paddle window and holds, on the logical clock.
    const controls = new Controls(ctx.clock, shift);

    // A resumed ride runs again in the same session and keeps its gear.
    let session: string | undefined;
    ctx.events.subscribe(trainerTargetPowerEvent, ({ payload }) => {
      target = payload.watts;
    });
    ctx.events.subscribe(workoutHaltChangedEvent, ({ payload }) => {
      halted = payload.state !== 'running';
    });

    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'idle' || payload.state === 'finished') {
        target = null;
        halted = false;
        return;
      }
      if (payload.state !== 'running' || payload.sessionId === session) {
        return;
      }
      session = payload.sessionId;
      halted = false;
      // A button pressed before the ride shifts nothing in it: a replay starts without that press.
      controls.reset();
      const drivetrain = frozen?.sessionId === session ? frozen.drivetrain : undefined;
      gears.drivetrain = drivetrain;
      if (drivetrain) {
        gears.ratios = drivetrainRatios(drivetrain);
        setPosition(ctx, gears, drivetrain, drivetrain.startGear);
      } else {
        gears.ratios = DEFAULT_RATIOS;
        setGear(ctx, gears, GEAR_DEFAULTS.startGear);
      }
    });

    const held = new Map<string, readonly ControllerButton[]>();
    ctx.events.subscribe(controllerButtonsChangedEvent, ({ payload }) => {
      const before = held.get(payload.deviceId) ?? [];
      held.set(payload.deviceId, payload.buttons);
      const drivetrain = gears.drivetrain;
      if (drivetrain) {
        controls.buttons(drivetrain, payload.deviceId, payload.buttons);
        return;
      }
      const by = shiftOf(before, payload.buttons);
      if (by !== 0 && !ergActive()) {
        const gear = shifted(gears.gear, by, gears.ratios.length);
        if (gear !== gears.gear) {
          setGear(ctx, gears, gear);
        }
      }
    });

    // The activity screen names the derailleur, whatever the groupset's controls (brief 19).
    ctx.events.subscribe(drivetrainShiftRequestedEvent, ({ payload }) => {
      shift({
        derailleur: payload.derailleur ?? 'rear',
        direction: payload.change === 'up' ? 'harder' : 'easier',
      });
    });
  },
});
