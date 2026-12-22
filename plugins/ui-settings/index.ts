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
  DEFAULT_LANGUAGE,
  definePlugin,
  hostStartedEvent,
  languageSchema,
} from '@ridrs/contracts';
import { z } from 'zod';
import { registerSources } from './source-selection.ts';
import { registerTrainer } from './trainer-choices.ts';

/** The language the rider chose (ADR 0072), kept apart from the preview's settings. */
const languageDocument = {
  name: 'language',
  version: 1,
  schema: z.object({ language: languageSchema }).strict(),
};

/** The rider's controller bindings (ADR 0098). */
const controllerDocument = {
  name: 'controller',
  version: 1,
  schema: z.object({ bindings: controllerBindingsSchema }).strict(),
};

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
        .catch((error: unknown) =>
          ctx.logger.warn(`Could not keep the language: ${String(error)}`),
        );
      return {};
    });

    const handTrainerChoices = await registerTrainer(ctx);
    // Display preferences never enter the ride recording. The settings store orders writes.
    // Apply defaults only when loading older documents. A partial edit must leave other fields alone.
    const schema = hudSettingsSchema.extend({
      routeDistance: hudSettingsSchema.shape.routeDistance.default(DEFAULT_HUD.routeDistance),
      lthrMarker: hudSettingsSchema.shape.lthrMarker.default(DEFAULT_HUD.lthrMarker),
    });
    const legacy = schema
      .omit({ powerAverageMarker: true, heartRateAverageMarker: true })
      .extend({ averages: z.boolean() })
      .transform(({ averages, ...settings }) => ({
        ...settings,
        powerAverageMarker: averages,
        heartRateAverageMarker: averages,
      }));
    const hud = ctx.settings.user({ name: 'hud', version: 1, schema: schema.or(legacy) });
    const display = await hud.read();
    ctx.state.set(hudSettingsState, HUD_KEY, display ?? DEFAULT_HUD);
    ctx.services.provide(hudSettingsSetService, async (patch) => {
      const current = ctx.state.entries(hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
      const settings = hudSettingsSchema.parse({ ...current, ...patch });
      ctx.state.set(hudSettingsState, HUD_KEY, settings);
      await hud
        .write(settings)
        .catch((error: unknown) =>
          ctx.logger.warn(`Could not keep HUD settings: ${String(error)}`),
        );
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
        .catch((error: unknown) =>
          ctx.logger.warn(`Could not keep the controller bindings: ${String(error)}`),
        );
      return {};
    });

    const sources = await registerSources(ctx);
    ctx.events.subscribe(hostStartedEvent, () => {
      sources.start();
      handTrainerChoices();
    });
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'finished') sources.afterRide();
      if (payload.state === 'running') handTrainerChoices();
    });
  },
});
