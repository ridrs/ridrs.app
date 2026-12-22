// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  DEFAULT_TRAINER_SHIFTING,
  TRAINER_CATCH_UP_KEY,
  TRAINER_COMPENSATION_KEY,
  TRAINER_FREEWHEEL_KEY,
  TRAINER_SHIFTING_KEY,
  type TrainerShiftingMode,
  trainerCatchUpChosenEvent,
  trainerCatchUpSetService,
  trainerCatchUpState,
  trainerCompensationChosenEvent,
  trainerCompensationSetService,
  trainerCompensationState,
  trainerControlChangedEvent,
  trainerFreewheelChosenEvent,
  trainerFreewheelSetService,
  trainerFreewheelState,
  trainerShiftingChosenEvent,
  trainerShiftingModeSchema,
  trainerShiftingSetService,
  trainerShiftingState,
} from '@ridrs/contracts';
import { z } from 'zod';
import type { PluginContext } from '@ridrs/contracts';

/** Who shifts the virtual gears (ADR 0134): ridrs over FTMS, or the trainer over the Zwift protocol. */
const shiftingDocument = {
  name: 'trainer-shifting',
  version: 1,
  schema: z.object({ mode: trainerShiftingModeSchema }).strict(),
};

/** The virtual freewheel (ADR 0135): off by default. */
const freewheelDocument = {
  name: 'trainer-freewheel',
  version: 1,
  schema: z.object({ enabled: z.boolean() }).strict(),
};

/** The inertia compensation (ADR 0136): off by default. */
const compensationDocument = {
  name: 'trainer-compensation',
  version: 1,
  schema: z.object({ enabled: z.boolean() }).strict(),
};

/** The catch-up assist (ADR 0137): off by default. */
const catchUpDocument = {
  name: 'trainer-catch-up',
  version: 1,
  schema: z.object({ enabled: z.boolean() }).strict(),
};

export function effectiveFreewheel(enabled: boolean, shifting: TrainerShiftingMode): boolean {
  return enabled && shifting === 'trainer';
}

export async function registerTrainer(ctx: PluginContext) {
  let started = false;
  // Who shifts (ADR 0134). The choice is an input of the ride (rule 13): handed to the trainer's
  // device plugin when the host has started, whenever it changes and with each ride, so that
  // the recording of a ride holds it. The state tells the rider how far the trainer's own
  // shifting is; it follows the trainer's control events.
  const shiftingKept = ctx.settings.user(shiftingDocument);
  let shifting: TrainerShiftingMode = (await shiftingKept.read())?.mode ?? DEFAULT_TRAINER_SHIFTING;
  let trainerStatus: {
    active: TrainerShiftingMode;
    zwift: 'idle' | 'not-offered' | 'handshaking' | 'ready' | 'no-answer' | 'gears-out-of-range';
    connected: boolean;
  } = {
    active: 'app',
    zwift: 'idle',
    connected: false,
  };
  const freewheelKept = ctx.settings.user(freewheelDocument);
  let freewheel = (await freewheelKept.read())?.enabled ?? false;
  const handFreewheel = (): void =>
    // Offered only with the trainer shifting itself (ADR 0135): with ridrs shifting a stored "on"
    // has no effect.
    ctx.inputs.accept(trainerFreewheelChosenEvent, {
      enabled: effectiveFreewheel(freewheel, shifting),
    });
  const publishShifting = (): void =>
    ctx.state.set(trainerShiftingState, TRAINER_SHIFTING_KEY, {
      chosen: shifting,
      ...trainerStatus,
    });
  const handShifting = (): void =>
    ctx.inputs.accept(trainerShiftingChosenEvent, { mode: shifting });
  publishShifting();
  ctx.events.subscribe(trainerControlChangedEvent, ({ payload }) => {
    trainerStatus = {
      active: payload.shifting?.active ?? 'app',
      zwift: payload.shifting?.zwift ?? 'not-offered',
      connected: payload.control !== 'lost',
    };
    publishShifting();
  });
  ctx.services.provide(trainerShiftingSetService, async ({ mode }) => {
    const before = effectiveFreewheel(freewheel, shifting);
    shifting = mode;
    publishShifting();
    if (started) {
      handShifting();
      // The effective freewheel choice follows who shifts.
      if (before !== effectiveFreewheel(freewheel, shifting)) handFreewheel();
    }
    await shiftingKept
      .write({ mode })
      .catch((error: unknown) => ctx.logger.warn(`Could not keep the shifting: ${String(error)}`));
    return {};
  });

  // The virtual freewheel (ADR 0135): its own choice, independent of who shifts, handed to the
  // ride the same way.
  ctx.state.set(trainerFreewheelState, TRAINER_FREEWHEEL_KEY, freewheel);
  ctx.services.provide(trainerFreewheelSetService, async ({ enabled }) => {
    freewheel = enabled;
    ctx.state.set(trainerFreewheelState, TRAINER_FREEWHEEL_KEY, freewheel);
    if (started) {
      handFreewheel();
    }
    await freewheelKept
      .write({ enabled })
      .catch((error: unknown) => ctx.logger.warn(`Could not keep the freewheel: ${String(error)}`));
    return {};
  });

  // The inertia compensation (ADR 0136): its own choice, handed to the ride the same way.
  const compensationKept = ctx.settings.user(compensationDocument);
  let compensation = (await compensationKept.read())?.enabled ?? false;
  const handCompensation = (): void =>
    ctx.inputs.accept(trainerCompensationChosenEvent, { enabled: compensation });
  ctx.state.set(trainerCompensationState, TRAINER_COMPENSATION_KEY, compensation);
  ctx.services.provide(trainerCompensationSetService, async ({ enabled }) => {
    compensation = enabled;
    ctx.state.set(trainerCompensationState, TRAINER_COMPENSATION_KEY, compensation);
    if (started) {
      handCompensation();
    }
    await compensationKept
      .write({ enabled })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not keep the compensation: ${String(error)}`),
      );
    return {};
  });

  // The catch-up assist (ADR 0137): its own choice, handed to the ride the same way. The trainer
  // plugin applies it only while the trainer shifts itself and the virtual freewheel is off.
  const catchUpKept = ctx.settings.user(catchUpDocument);
  let catchUp = (await catchUpKept.read())?.enabled ?? false;
  const handCatchUp = (): void =>
    ctx.inputs.accept(trainerCatchUpChosenEvent, { enabled: catchUp });
  ctx.state.set(trainerCatchUpState, TRAINER_CATCH_UP_KEY, catchUp);
  ctx.services.provide(trainerCatchUpSetService, async ({ enabled }) => {
    catchUp = enabled;
    ctx.state.set(trainerCatchUpState, TRAINER_CATCH_UP_KEY, catchUp);
    if (started) {
      handCatchUp();
    }
    await catchUpKept
      .write({ enabled })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not keep the catch-up assist: ${String(error)}`),
      );
    return {};
  });

  return () => {
    started = true;
    handShifting();
    handFreewheel();
    handCompensation();
    handCatchUp();
  };
}
