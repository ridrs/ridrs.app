// SPDX-License-Identifier: AGPL-3.0-or-later

import type { CompletedWorkout, DataSource, Language } from '@ridrs/contracts';
import { localizeNumber } from '@ridrs/ui-sdk';
import { mergeCompleted, type RideSource, ridrsSessions } from '@ridrs/workout';

export interface RideStatsSummary {
  readonly rides: string;
  readonly ridingTime: string;
}

/** Formats cumulative riding seconds into a compact display value (`0 h`, `45 min`, `2.5 h`, `140 h`). */
export function formatTotalDuration(totalSeconds: number, language: Language): string {
  if (totalSeconds <= 0) return '0 h';
  if (totalSeconds < 3600) {
    return `${Math.max(1, Math.round(totalSeconds / 60))} min`;
  }
  const hours = totalSeconds / 3600;
  if (hours >= 100) {
    return `${localizeNumber(String(Math.round(hours)), language)} h`;
  }
  const roundedTenths = Math.round(hours * 10) / 10;
  if (Number.isInteger(roundedTenths)) {
    return `${localizeNumber(String(roundedTenths), language)} h`;
  }
  return `${localizeNumber(roundedTenths.toFixed(1), language)} h`;
}

/**
 * Summarises unique completed rides across all `training.history` providers (`mergeCompleted`):
 * their number and their riding time. No distance: the providers' rides carry none (ADR 0132).
 */
export function summarizeRides(
  histories: ReadonlyMap<string, DataSource<{ readonly workouts: readonly CompletedWorkout[] }>>,
  language: Language,
): RideStatsSummary {
  const sources: RideSource[] = [...histories.values()].map((entry) => ({
    provider: entry.provider,
    writable: entry.writable,
    rides: entry.data?.workouts ?? [],
  }));
  const merged = mergeCompleted(
    sources.map((s) => s.rides),
    ridrsSessions(sources),
  );
  const totalSeconds = merged.reduce((sum, ride) => sum + (ride.durationSeconds ?? 0), 0);

  return {
    rides: localizeNumber(String(merged.length), language),
    ridingTime: formatTotalDuration(totalSeconds, language),
  };
}
