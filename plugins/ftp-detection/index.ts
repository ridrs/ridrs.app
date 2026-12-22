// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  activityAthleteEvent,
  activityStateChangedEvent,
  athleteProfileState,
  type DataSource,
  DEFAULT_FTP_WINDOW_MINUTES,
  DEFAULT_PROVIDER,
  dataSourceState,
  definePlugin,
  FTP_DETECTION_KEY,
  type FtpDetection,
  type FtpWindowMinutes,
  ftpDetectionSetService,
  ftpDetectionState,
  metricPowerEvent,
  PROVIDER_FTP_WINDOW,
  rideFtpTestState,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutStepChangedEvent,
} from '@ridrs/contracts';
import { z } from 'zod';
import { FtpDetector } from './detector.ts';

/** How often a running ride's FTP test is written: its estimate moves once a second. */
const EVERY_MS = 1000;
const ATHLETE_PROFILE = 'athlete.profile';

const windowDocument = {
  name: 'window',
  version: 1,
  schema: z.object({ windowMinutes: z.union([z.literal(20), z.literal(30)]) }).strict(),
};

/** The window the next ride uses (F6): the provider's within 10–60 min, else ridrs' own. */
export function windowOf(
  windowMinutes: FtpWindowMinutes,
  providerSeconds: number | undefined,
): FtpDetection['applies'] {
  return providerSeconds !== undefined &&
    providerSeconds >= PROVIDER_FTP_WINDOW.minSeconds &&
    providerSeconds <= PROVIDER_FTP_WINDOW.maxSeconds
    ? { seconds: providerSeconds, from: 'provider' }
    : { seconds: windowMinutes * 60, from: 'ridrs' };
}

/**
 * FTP from a ride (ADR 0172): the ramp test's estimate and result and the FTP of the best sustained
 * power, as app state `ride.ftp-test`, derived from the ride's events like the ride summary. Not
 * on the bus and not recorded (AGENTS.md rule 13); only the latest ride is kept. It owns ridrs'
 * own window too (`ftp.detection`), a user setting.
 */
export default definePlugin({
  async start(ctx) {
    const kept = ctx.settings.user(windowDocument);
    let windowMinutes: FtpWindowMinutes =
      (await kept.read())?.windowMinutes ?? DEFAULT_FTP_WINDOW_MINUTES;
    let provider = DEFAULT_PROVIDER;
    let profiles: ReadonlyMap<string, DataSource<AthleteProfile>> = new Map();
    const providerSeconds = (): number | undefined =>
      profiles.get(provider)?.data?.ftpEstimateSeconds;

    const publishSettings = (): void => {
      const seconds = providerSeconds();
      ctx.state.set(ftpDetectionState, FTP_DETECTION_KEY, {
        windowMinutes,
        ...(seconds === undefined ? {} : { providerSeconds: seconds }),
        applies: windowOf(windowMinutes, seconds),
      });
    };
    publishSettings();

    ctx.state.watch(dataSourceState, ({ entries }) => {
      provider = entries.get(ATHLETE_PROFILE)?.provider ?? DEFAULT_PROVIDER;
      publishSettings();
    });
    ctx.state.watch(athleteProfileState, ({ entries }) => {
      profiles = new Map(entries);
      publishSettings();
    });
    ctx.services.provide(ftpDetectionSetService, async (request) => {
      windowMinutes = request.windowMinutes;
      publishSettings();
      await kept
        .write({ windowMinutes })
        .catch((error: unknown) =>
          ctx.logger.warn(`Could not keep the FTP window: ${String(error)}`),
        );
      return {};
    });

    let detector: FtpDetector | undefined;
    let workoutKey: string | undefined;
    let ftp: { readonly sessionId: string; readonly ftp: number | undefined } | undefined;
    let timer: number | undefined;

    const write = (): void => {
      if (!detector) return;
      detector.advance(ctx.clock.now());
      ctx.state.set(rideFtpTestState, detector.sessionId, detector.summary());
    };
    const stopTimer = (): void => {
      if (timer !== undefined) ctx.clock.cancel(timer);
      timer = undefined;
    };

    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      const now = ctx.clock.now();
      if (payload.state === 'idle') {
        stopTimer();
        workoutKey = undefined;
        return;
      }
      const nextKey = payload.workout ? JSON.stringify(payload.workout.workout) : undefined;
      if (detector?.sessionId !== payload.sessionId) {
        if (detector) ctx.state.remove(rideFtpTestState, detector.sessionId);
        workoutKey = nextKey;
        detector = new FtpDetector(payload.sessionId, now, {
          ...(payload.workout ? { workout: payload.workout.workout } : {}),
          window: windowOf(windowMinutes, providerSeconds()),
        });
        if (ftp?.sessionId === payload.sessionId) detector.setRideFtp(ftp.ftp);
      } else if (nextKey !== workoutKey) {
        workoutKey = nextKey;
        detector.setWorkout(payload.workout?.workout, now);
      }
      const running = payload.state === 'running';
      detector.setRunning(running, now);
      if (running && timer === undefined) timer = ctx.clock.scheduleEvery(EVERY_MS, write);
      if (!running) stopTimer();
      write();
    });

    ctx.events.subscribe(activityAthleteEvent, ({ payload }) => {
      ftp = { sessionId: payload.sessionId, ftp: payload.athlete.ftp };
      if (detector?.sessionId === payload.sessionId) detector.setRideFtp(payload.athlete.ftp);
    });
    ctx.events.subscribe(workoutStepChangedEvent, ({ payload }) =>
      detector?.stepChanged(payload.index, payload.startedAt),
    );
    ctx.events.subscribe(workoutHaltChangedEvent, ({ payload }) =>
      detector?.halted(payload.state, ctx.clock.now()),
    );
    ctx.events.subscribe(workoutIntensityChangedEvent, ({ payload }) =>
      detector?.setIntensity(payload.percent),
    );
    ctx.events.subscribe(metricPowerEvent, ({ payload }) =>
      detector?.setPower(
        payload.status === 'available' ? payload.value : undefined,
        ctx.clock.now(),
      ),
    );
  },
});
