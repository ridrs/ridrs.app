// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  drivetrainFreewheelCapability,
  type PluginContext,
  type TemporalSeriesWriter,
  trainerControlChangedEvent,
  trainerFreewheelChosenEvent,
  trainerTargetPowerEvent,
} from '@ridrs/contracts';

const writers = new WeakMap<PluginContext, TemporalSeriesWriter>();

/**
 * The virtual freewheel's switch (ADR 0135). The rider's choice arrives as the input
 * `trainer.freewheel-chosen` and becomes the series `drivetrain.freewheel`, which the virtual
 * speed reads at its steps: 0 the option is inactive, 1 it is on while ridrs shifts (mode 1), 2 it
 * is on while the trainer shifts itself (mode 2); the criterion of "the pedals have caught up"
 * differs between them. In ERG the option is inactive: the trainer holds a power, the virtual gear
 * and the pedals' speed mean nothing then. Like the virtual gear the series holds and never goes
 * stale; until the first input it is empty and the option is off.
 */
export default definePlugin({
  initialize(ctx) {
    writers.set(
      ctx,
      ctx.temporal.writer(drivetrainFreewheelCapability, { strategy: 'hold', stale: 'never' }),
    );
    ctx.capabilities.provide(drivetrainFreewheelCapability, { defaultEnabled: false });
  },

  start(ctx) {
    const writer = writers.get(ctx);
    if (!writer) {
      return;
    }
    let enabled = false;
    let erg = false;
    let trainerShifts = false;
    let written: number | undefined;
    const write = (): void => {
      // Never the mode-1 criterion (ADR 0135: the study rejects it): with ridrs shifting, also while
      // the trainer's Zwift mode is not (yet or any longer) active, the option is inactive.
      const value = enabled && !erg && trainerShifts ? 2 : 0;
      if (value === written) {
        return;
      }
      written = value;
      const now = ctx.clock.now();
      const measurement = { value, measuredAt: now, receivedAt: now, sourceId: ctx.manifest.id };
      if (writer.record(measurement) === 'late') {
        // Two changes within the same millisecond: the last one counts.
        writer.reset();
        writer.record(measurement);
      }
    };
    ctx.events.subscribe(trainerFreewheelChosenEvent, ({ payload }) => {
      enabled = payload.enabled;
      write();
    });
    ctx.events.subscribe(trainerTargetPowerEvent, ({ payload }) => {
      erg = payload.watts !== null;
      write();
    });
    ctx.events.subscribe(trainerControlChangedEvent, ({ payload }) => {
      trainerShifts = payload.shifting?.active === 'trainer';
      write();
    });
  },
});
