// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  type UiCapabilityInput,
  type Workout,
  workoutChartCapability,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useAthleteProfile } from '@ridrs/ui-sdk/react';
import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

export { chartWorkout } from '@ridrs/workout';

/** What colours and labels the chart: the athlete's FTP, thresholds and zones. */
export type ChartAthlete = NonNullable<UiCapabilityInput<typeof workoutChartCapability>['athlete']>;

export function chartAthlete(profile: AthleteProfile | undefined): ChartAthlete | undefined {
  if (!profile) return undefined;
  const { ftp, lthr, maxHeartRate, powerZones, heartRateZones } = profile;
  const athlete = {
    ...(ftp === undefined ? {} : { ftp }),
    ...(lthr === undefined ? {} : { lthr }),
    ...(maxHeartRate === undefined ? {} : { maxHeartRate }),
    ...(powerZones === undefined ? {} : { powerZones }),
    ...(heartRateZones === undefined ? {} : { heartRateZones }),
  };
  return Object.keys(athlete).length === 0 ? undefined : athlete;
}

/** The chart of a workout, or `fallback` while the chart plugin is not there (ADR 0083). */
export const WorkoutChartSlot = memo(function WorkoutChartSlot({
  ctx,
  workout,
  athlete,
  variant,
  intensityColours = false,
  fallback,
  onAvailability,
}: {
  readonly ctx: UiContext;
  readonly workout: Workout;
  readonly athlete: ChartAthlete | undefined;
  readonly variant: 'micro' | 'mini';
  readonly intensityColours?: boolean;
  readonly fallback?: ReactNode;
  /** Told whether the chart is drawn, so the caller can leave out what the chart says itself. */
  readonly onAvailability?: (available: boolean) => void;
}) {
  const place = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(false);
  const handle = useRef<ReturnType<typeof ctx.render<typeof workoutChartCapability>>>(undefined);
  const input = useMemo(
    () => ({ workout, ...(athlete ? { athlete } : {}), variant, intensityColours }),
    [workout, athlete, variant, intensityColours],
  );
  const told = useRef(onAvailability);
  told.current = onAvailability;
  const latest = useRef(input);
  latest.current = input;

  useEffect(() => {
    const container = place.current;
    if (!container) return undefined;
    try {
      const drawing = ctx.render(workoutChartCapability, container, latest.current);
      handle.current = drawing;
      const stop = drawing.onAvailability((now) => {
        setAvailable(now);
        told.current?.(now);
      });
      return () => {
        stop();
        drawing.release();
        handle.current = undefined;
      };
    } catch (error) {
      ctx.logger.warn(`The workout chart could not be drawn: ${String(error)}`);
      return undefined;
    }
  }, [ctx]);

  // Not on the first render: the drawing was made with this input.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      handle.current?.update(input);
    } catch (error) {
      ctx.logger.warn(`The workout chart refused its input: ${String(error)}`);
    }
  }, [ctx, input]);

  return (
    <>
      <div ref={place} className="tr-chart" data-variant={variant} data-available={available} />
      {available ? null : fallback}
    </>
  );
});

/** The athlete the charts colour by: the profile of the chosen source (ADR 0075). */
export function useChartAthlete(ctx: UiContext): ChartAthlete | undefined {
  const profile = useAthleteProfile(ctx);
  return useMemo(() => chartAthlete(profile), [profile]);
}

export const CHART_SLOT_CSS = `
.tr-chart { pointer-events: none; }
.tr-chart:empty { display: none; }
.tw-entry .tr-chart { margin: 2px 0; }
.se-matches .pv-cards:has(.tr-library-open[data-search="true"]) {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); }
.tr-library-card:has(.tr-library-open[data-search="true"]) { flex-direction: row; align-items: center; }
.tr-library-card:has(.tr-library-open[data-search="true"]) > .pv-row { margin: 0; flex: none; }
.tr-library-open[data-search="true"] { min-width: 0; display: grid; align-items: center; grid-template-columns: minmax(0, 1fr) 32%;
  gap: var(--ridrs-space-1) var(--ridrs-space-3); overflow-wrap: anywhere; }
.tr-library-open[data-search="true"] .pv-muted { text-wrap: balance; }
.tr-library-open[data-search="true"] .tr-chart { grid-area: 1 / 2 / 3 / 3; min-width: 0; }
.tr-library-open { width: 100%; }
.tr-library-open h4 { margin: 0; font-size: 16px; font-weight: 400; }
`;
