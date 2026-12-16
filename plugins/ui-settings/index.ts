// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  APP_LANGUAGE_KEY,
  DEFAULT_HUD,
  HUD_KEY,
  hudSettingsSchema,
  hudSettingsSetService,
  hudSettingsState,
  activityStateChangedEvent,
  CONTROLLER_BINDINGS_KEY,
  controllerBindingsSchema,
  controllerBindingsSetService,
  controllerBindingsState,
  DEFAULT_CONTROLLER_BINDINGS,
  appLanguageSetService,
  appLanguageState,
  athleteProfileChangedEvent,
  athleteProfileState,
  DEFAULT_LANGUAGE,
  DEFAULT_PROVIDER,
  DEFAULT_TRAINER_SHIFTING,
  type DataSource,
  type AthleteProfile,
  dataLibrarySourcesState,
  dataSelectService,
  dataSourceState,
  dataToggleLibraryService,
  dataToggleUploadService,
  dataUploadTargetsState,
  definePlugin,
  hostStartedEvent,
  languageSchema,
  type RideAthlete,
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
  trainingAccountState,
  trainingCalendarState,
  trainingLibraryState,
  LIBRARY_SOURCES_KEY,
  UPLOAD_TARGETS_KEY,
} from '@ridrs/contracts';
import { z } from 'zod';
import { DATA_SOURCES_DOCUMENT } from './data-sources.ts';

/** The language the rider chose (ADR 0072), kept apart from the preview's settings. */
const languageDocument = {
  name: 'language',
  version: 1,
  schema: z.object({ language: languageSchema }).strict(),
};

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

/** The rider's controller bindings (ADR 0098). */
const controllerDocument = {
  name: 'controller',
  version: 1,
  schema: z.object({ bindings: controllerBindingsSchema }).strict(),
};

/** The data types with a choice (ADR 0075); the library has none. */
const ATHLETE_PROFILE = 'athlete.profile';
const DATA_TYPES: readonly string[] = [ATHLETE_PROFILE, 'training.calendar'];

/** What a ride uses of a source's profile: the values that change the ride, never the name. */
function rideAthleteOf(source: DataSource<AthleteProfile>): RideAthlete {
  const { ftp, weight } = source.data ?? {};
  return {
    provider: source.provider,
    ...(ftp === undefined ? {} : { ftp }),
    ...(weight === undefined ? {} : { weight }),
  };
}

// The rest of this plugin lives in its client module (see `ui` in the manifest). The host side
// owns the app's language: every UI plugin watches it, so it must be there before they render.
// It owns the choice of the data sources as well (ADR 0075) and hands the chosen athlete profile
// to the next ride as the input `athlete.profile-changed`, as the garage hands over the bicycle.
export default definePlugin({
  async start(ctx) {
    const kept = ctx.settings.user(languageDocument);
    const stored = await kept.read();
    ctx.state.set(appLanguageState, APP_LANGUAGE_KEY, stored?.language ?? DEFAULT_LANGUAGE);
    // The change takes effect at once, like every setting; keeping it follows. A language that
    // could not be kept still holds until ridrs restarts.
    ctx.services.provide(appLanguageSetService, async ({ language }) => {
      ctx.state.set(appLanguageState, APP_LANGUAGE_KEY, language);
      await kept
        .write({ language })
        .catch((error: unknown) => ctx.logger.warn(`Could not keep the language: ${String(error)}`));
      return {};
    });

    // Who shifts (ADR 0134). The choice is an input of the ride (rule 13): handed to the trainer's
    // device plugin when the host has started, whenever it changes and with each ride, so that
    // the recording of a ride holds it. The state tells the rider how far the trainer's own
    // shifting is; it follows the trainer's control events.
    const shiftingKept = ctx.settings.user(shiftingDocument);
    let shifting: TrainerShiftingMode = (await shiftingKept.read())?.mode ?? DEFAULT_TRAINER_SHIFTING;
    let trainerStatus: { active: TrainerShiftingMode; zwift: 'idle' | 'not-offered' | 'handshaking' | 'ready' | 'no-answer' | 'gears-out-of-range'; connected: boolean } = {
      active: 'app',
      zwift: 'idle',
      connected: false,
    };
    const publishShifting = (): void =>
      ctx.state.set(trainerShiftingState, TRAINER_SHIFTING_KEY, { chosen: shifting, ...trainerStatus });
    const handShifting = (): void => ctx.inputs.accept(trainerShiftingChosenEvent, { mode: shifting });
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
      shifting = mode;
      publishShifting();
      if (started) {
        handShifting();
        // The effective freewheel choice follows who shifts.
        handFreewheel();
      }
      await shiftingKept
        .write({ mode })
        .catch((error: unknown) => ctx.logger.warn(`Could not keep the shifting: ${String(error)}`));
      return {};
    });

    // The virtual freewheel (ADR 0135): its own choice, independent of who shifts, handed to the
    // ride the same way.
    const freewheelKept = ctx.settings.user(freewheelDocument);
    let freewheel = (await freewheelKept.read())?.enabled ?? false;
    const handFreewheel = (): void =>
      // Offered only with the trainer shifting itself (ADR 0135): with ridrs shifting a stored "on"
      // has no effect.
      ctx.inputs.accept(trainerFreewheelChosenEvent, { enabled: freewheel && shifting === 'trainer' });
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
        .catch((error: unknown) => ctx.logger.warn(`Could not keep the compensation: ${String(error)}`));
      return {};
    });

    // The catch-up assist (ADR 0137): its own choice, handed to the ride the same way. The trainer
    // plugin applies it only while the trainer shifts itself and the virtual freewheel is off.
    const catchUpKept = ctx.settings.user(catchUpDocument);
    let catchUp = (await catchUpKept.read())?.enabled ?? false;
    const handCatchUp = (): void => ctx.inputs.accept(trainerCatchUpChosenEvent, { enabled: catchUp });
    ctx.state.set(trainerCatchUpState, TRAINER_CATCH_UP_KEY, catchUp);
    ctx.services.provide(trainerCatchUpSetService, async ({ enabled }) => {
      catchUp = enabled;
      ctx.state.set(trainerCatchUpState, TRAINER_CATCH_UP_KEY, catchUp);
      if (started) {
        handCatchUp();
      }
      await catchUpKept
        .write({ enabled })
        .catch((error: unknown) => ctx.logger.warn(`Could not keep the catch-up assist: ${String(error)}`));
      return {};
    });

    // Display preferences never enter the ride recording. The settings store orders writes.
    // Apply defaults only when loading older documents. A partial edit must leave other fields alone.
    const schema = hudSettingsSchema.extend({
      routeDistance: hudSettingsSchema.shape.routeDistance.default(DEFAULT_HUD.routeDistance),
      lthrMarker: hudSettingsSchema.shape.lthrMarker.default(DEFAULT_HUD.lthrMarker),
    });
    const legacy = schema.omit({ powerAverageMarker: true, heartRateAverageMarker: true })
      .extend({ averages: z.boolean() })
      .transform(({ averages, ...settings }) => ({
        ...settings, powerAverageMarker: averages, heartRateAverageMarker: averages,
      }));
    const hud = ctx.settings.user({ name: 'hud', version: 1, schema: schema.or(legacy) });
    const display = await hud.read();
    ctx.state.set(hudSettingsState, HUD_KEY, display ?? DEFAULT_HUD);
    ctx.services.provide(hudSettingsSetService, async (patch) => {
      const current = ctx.state.entries(hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
      const settings = hudSettingsSchema.parse({ ...current, ...patch });
      ctx.state.set(hudSettingsState, HUD_KEY, settings);
      await hud.write(settings)
        .catch((error: unknown) => ctx.logger.warn(`Could not keep HUD settings: ${String(error)}`));
      return {};
    });

    // The controller's bindings, like the language: at once, then kept. Bindings that cannot be
    // read any more give way to the defaults.
    const controller = ctx.settings.user(controllerDocument);
    const keptBindings = await controller.read().catch(() => undefined);
    ctx.state.set(
      controllerBindingsState,
      CONTROLLER_BINDINGS_KEY,
      keptBindings?.bindings ?? DEFAULT_CONTROLLER_BINDINGS,
    );
    ctx.services.provide(controllerBindingsSetService, async ({ bindings }) => {
      ctx.state.set(controllerBindingsState, CONTROLLER_BINDINGS_KEY, bindings);
      await controller
        .write({ bindings })
        .catch((error: unknown) => ctx.logger.warn(`Could not keep the controller bindings: ${String(error)}`));
      return {};
    });

    // The rider's choice per data type. It stays in the document when its provider is gone, so
    // the provider comes back with the choice; the state holds the provider in use.
    const sources = ctx.settings.user(DATA_SOURCES_DOCUMENT);
    const storedSources = await sources.read();
    const chosen = new Map(Object.entries(storedSources?.sources ?? {}));
    const disabledUploads = new Set<string>(storedSources?.disabledUploads ?? []);
    const excludedLibraries = new Set<string>(storedSources?.excludedLibraries ?? []);
    let started = false;
    const inUse = new Map<string, string>();
    let handedOver: string | undefined;

    const publishUploadTargets = () =>
      ctx.state.set(dataUploadTargetsState, UPLOAD_TARGETS_KEY, {
        disabled: [...disabledUploads].sort(),
      });

    publishUploadTargets();

    // The workout libraries left out (ADR 0150): their providers watch this and step back.
    const publishLibrarySources = () =>
      ctx.state.set(dataLibrarySourcesState, LIBRARY_SOURCES_KEY, {
        excluded: [...excludedLibraries].sort(),
      });

    publishLibrarySources();

    const keepChoices = () =>
      sources
        .write({
          sources: Object.fromEntries(chosen),
          ...(disabledUploads.size > 0 ? { disabledUploads: [...disabledUploads].sort() } : {}),
          ...(excludedLibraries.size > 0 ? { excludedLibraries: [...excludedLibraries].sort() } : {}),
        })
        .catch((error: unknown) => ctx.logger.warn(`Could not keep the data sources: ${String(error)}`));

    /** The providers of each data type with a choice. */
    const providersOf = (type: string): ReadonlyMap<string, unknown> =>
      type === ATHLETE_PROFILE
        ? ctx.state.entries(athleteProfileState)
        : ctx.state.entries(trainingCalendarState);

    /**
     * The source of a data type the rider has not chosen: a service whose account the rider
     * connected (or is connecting, or whose sign-in failed), so a connected rider keeps seeing
     * that service and a rider who connects later sees it at once; else ridrs.
     */
    const implicitChoice = (type: string): string => {
      const accounts = ctx.state.entries(trainingAccountState);
      return (
        [...providersOf(type).keys()]
          .filter((provider) => provider !== DEFAULT_PROVIDER)
          .sort()
          .find((provider) => {
            const state = accounts.get(provider)?.state;
            return state !== undefined && state !== 'disconnected';
          }) ?? DEFAULT_PROVIDER
      );
    };

    /** The provider in use: the chosen one, or ridrs once the host has started and it is gone. */
    const evaluate = (force = false): void => {
      for (const type of DATA_TYPES) {
        const entries = providersOf(type);
        const choice = chosen.get(type) ?? implicitChoice(type);
        const provider = !started || entries.has(choice) ? choice : DEFAULT_PROVIDER;
        if (provider !== inUse.get(type)) {
          inUse.set(type, provider);
          ctx.state.set(dataSourceState, type, { provider });
        }
      }
      // The profile of the provider in use goes to the next ride.
      const profiles = ctx.state.entries(athleteProfileState);
      const source = profiles.get(inUse.get(ATHLETE_PROFILE) ?? DEFAULT_PROVIDER);
      if (!started || !source) {
        return;
      }
      const athlete = rideAthleteOf(source);
      const json = JSON.stringify(athlete);
      if (force || json !== handedOver) {
        handedOver = json;
        ctx.inputs.accept(athleteProfileChangedEvent, athlete);
      }
    };

    evaluate();
    ctx.state.watch(athleteProfileState, () => evaluate());
    ctx.state.watch(trainingCalendarState, () => evaluate());
    ctx.state.watch(trainingAccountState, () => evaluate());
    // Providers start in turn: the choice counts as gone only when all of them have started.
    ctx.events.subscribe(hostStartedEvent, () => {
      started = true;
      evaluate();
      handShifting();
      handFreewheel();
      handCompensation();
      handCatchUp();
    });
    // A ride continued from its journal re-enters the athlete it recorded; the profile as it is
    // now is handed over again when that ride finishes, for the next one (as the garage does).
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'finished') {
        evaluate(true);
      } else if (payload.state === 'running') {
        handShifting();
        handFreewheel();
        handCompensation();
        handCatchUp();
      }
    });

    ctx.services.provide(dataSelectService, async ({ key, provider }) => {
      if (!DATA_TYPES.includes(key)) {
        throw new Error(`"${key}" is no data type with a choice`);
      }
      if (!providersOf(key).has(provider)) {
        throw new Error(`"${provider}" does not offer ${key}`);
      }
      chosen.set(key, provider);
      evaluate();
      await keepChoices();
      return {};
    });

    ctx.services.provide(dataToggleUploadService, async ({ provider, enabled }) => {
      if (!ctx.state.entries(trainingAccountState).has(provider)) {
        throw new Error(`"${provider}" is no upload service`);
      }
      if (enabled) {
        disabledUploads.delete(provider);
      } else {
        disabledUploads.add(provider);
      }
      publishUploadTargets();
      await keepChoices();
      return {};
    });

    ctx.services.provide(dataToggleLibraryService, async ({ provider, included }) => {
      if (provider === DEFAULT_PROVIDER) {
        throw new Error('The library on this device is always included');
      }
      // A library left out has removed its entry: it can still be included again.
      if (!ctx.state.entries(trainingLibraryState).has(provider) && !excludedLibraries.has(provider)) {
        throw new Error(`"${provider}" offers no workout library`);
      }
      if (included) {
        excludedLibraries.delete(provider);
      } else {
        excludedLibraries.add(provider);
      }
      publishLibrarySources();
      await keepChoices();
      return {};
    });
  },
});
