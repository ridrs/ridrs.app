// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  athleteProfileState,
  DEFAULT_PROVIDER,
  dataLibrarySourcesState,
  dataSelectService,
  dataSourceState,
  dataToggleLibraryService,
  dataToggleUploadService,
  dataUploadTargetsState,
  trainingAccountState,
  trainingCalendarState,
  trainingLibraryState,
  LIBRARY_SOURCES_KEY,
  UPLOAD_TARGETS_KEY,
} from '@ridrs/contracts';
import { DATA_SOURCES_DOCUMENT } from './data-sources.ts';
import type { PluginContext } from '@ridrs/contracts';
import { profileHandover } from './ride-profile.ts';

/** The data types with a choice (ADR 0075); the library has none. */
const ATHLETE_PROFILE = 'athlete.profile';
const DATA_TYPES: readonly string[] = [ATHLETE_PROFILE, 'training.calendar'];

export function selectedProvider(
  choice: string | undefined,
  available: ReadonlyMap<string, unknown>,
  accounts: ReadonlyMap<string, { readonly state: string }>,
  started: boolean,
): string {
  const preferred =
    choice ??
    [...available.keys()]
      .filter((id) => id !== DEFAULT_PROVIDER)
      .sort()
      .find((id) => {
        const account = accounts.get(id);
        return account && account.state !== 'disconnected';
      }) ??
    DEFAULT_PROVIDER;
  return !started || available.has(preferred) ? preferred : DEFAULT_PROVIDER;
}

export async function registerSources(ctx: PluginContext) {
  const handOver = profileHandover(ctx);
  // The rider's choice per data type. It stays in the document when its provider is gone, so
  // the provider comes back with the choice; the state holds the provider in use.
  const sources = ctx.settings.user(DATA_SOURCES_DOCUMENT);
  const storedSources = await sources.read();
  const chosen = new Map(Object.entries(storedSources?.sources ?? {}));
  const disabledUploads = new Set<string>(storedSources?.disabledUploads ?? []);
  const excludedLibraries = new Set<string>(storedSources?.excludedLibraries ?? []);
  let started = false;
  const inUse = new Map<string, string>();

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
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not keep the data sources: ${String(error)}`),
      );

  /** The providers of each data type with a choice. */
  const providersOf = (type: string): ReadonlyMap<string, unknown> =>
    type === ATHLETE_PROFILE
      ? ctx.state.entries(athleteProfileState)
      : ctx.state.entries(trainingCalendarState);

  /** The provider in use: the chosen one, or ridrs once the host has started and it is gone. */
  const evaluate = (force = false): void => {
    for (const type of DATA_TYPES) {
      const entries = providersOf(type);
      const provider = selectedProvider(
        chosen.get(type),
        entries,
        ctx.state.entries(trainingAccountState),
        started,
      );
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
    handOver(source, force);
  };

  evaluate();
  ctx.state.watch(athleteProfileState, () => evaluate());
  ctx.state.watch(trainingCalendarState, () => evaluate());
  ctx.state.watch(trainingAccountState, () => evaluate());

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
    if (
      !ctx.state.entries(trainingLibraryState).has(provider) &&
      !excludedLibraries.has(provider)
    ) {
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

  return {
    start() {
      started = true;
      evaluate();
    },
    afterRide() {
      evaluate(true);
    },
  };
}
