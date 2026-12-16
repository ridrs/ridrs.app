// SPDX-License-Identifier: Apache-2.0

import {
  athleteProfileState,
  DEFAULT_PROVIDER,
  dataSourceState,
  type Language,
  type RouteOffer,
  type StateDefinition,
  trainingLibraryLoadService,
  trainingLibraryState,
} from '@ridrs/contracts';
import { useEffect, useState } from 'react';
import type { UiContext } from './contract.ts';
import { type Catalogs, watchLanguage } from './language.ts';

/** The app's language (ADR 0072); the component renders again when it changes. */
export function useLanguage(ctx: UiContext): Language {
  const [language, setLanguage] = useState<Language>(() => {
    let first: Language | undefined;
    // Reads the current language at once, without keeping the watch.
    watchLanguage(ctx, (l) => {
      first ??= l;
    })();
    return first as Language;
  });
  useEffect(() => watchLanguage(ctx, setLanguage), [ctx]);
  return language;
}

/** The plugin's texts in the app's language (ADR 0072). */
export function useMessages<T>(ctx: UiContext, catalogs: Catalogs<T>): T {
  return catalogs[useLanguage(ctx)];
}

/**
 * Every entry of an app state topic (ADR 0068), by key, and again whenever it changes; empty
 * until the first delivery. Needs the topic in the plugin's `ui.state`.
 */
export function useStateEntries<T>(
  ctx: UiContext,
  topic: StateDefinition<T>,
): ReadonlyMap<string, T> {
  const [entries, setEntries] = useState<ReadonlyMap<string, T>>(() => new Map());
  useEffect(() => ctx.state.watch(topic, (view) => setEntries(view.entries)), [ctx, topic]);
  return entries;
}

/** The same stream notices in the briefing and both video landscapes. */
export function streamNotice(
  status: NonNullable<RouteOffer['stream']>['status'],
  language: Language,
) {
  if (!status) return undefined;
  const messages = {
    buffering: { en: 'Buffering video…', de: 'Video wird gepuffert …' },
    slow: { en: 'Slow connection', de: 'Langsame Verbindung' },
    reconnecting: { en: 'Reconnecting…', de: 'Verbindung wird wiederhergestellt …' },
    interrupted: { en: 'Stream interrupted', de: 'Stream unterbrochen' },
  };
  return messages[status][language];
}

/** Profile of the chosen source. Requires athlete.profile and data.source in ui.state. */
export function useAthleteProfile(ctx: UiContext) {
  const profiles = useStateEntries(ctx, athleteProfileState);
  const chosen =
    useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  return profiles.get(chosen)?.data;
}

/** Ask for remote libraries only when a catalogue is open. Fresh data costs no request (ADR 0078). */
export function useWorkoutLibraries(ctx: UiContext) {
  const libraries = useStateEntries(ctx, trainingLibraryState);
  const providers = [...libraries.keys()]
    .filter((id) => id !== DEFAULT_PROVIDER)
    .sort()
    .join(',');
  useEffect(() => {
    for (const key of providers.split(',').filter(Boolean)) {
      ctx
        .call(trainingLibraryLoadService, { key })
        .catch((error: unknown) =>
          ctx.logger.warn(`Cannot load library "${key}": ${String(error)}`),
        );
    }
  }, [ctx, providers]);
  return libraries;
}
