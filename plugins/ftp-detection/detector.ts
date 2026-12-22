// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RideFtpTest, Workout } from '@ridrs/contracts';
import { FTP_TEST, type Ramp, rampEstimate, rampOf, sustainedFtp } from '@ridrs/workout';

type RampState = 'before' | 'running' | 'ended';

interface StepAt {
  /** The ramp step, 0-based. */
  readonly offset: number;
  readonly startedAt: number;
}

export interface DetectorOptions {
  /** The ride's workout, its targets in watts. */
  readonly workout?: Workout;
  readonly window: RideFtpTest['window'];
}

/**
 * The FTP test of one ride (ADR 0172), from the values the ride had over its time. Pure: the
 * caller says what time it is (the ride's clock), so the same events give the same result.
 *
 * The ramp: the FTP if the rider stopped now, by Kuipers from the time held in the step they are
 * in. It ends when the workout halts, the rider skips a step, the ride stands still, or after
 * `lowMs` below `lowShare` of the target; the time below the target does not count.
 *
 * The sustained power: the best mean over the window of whole seconds of ride time in a row with
 * a power reading; a second without one breaks the run.
 */
export class FtpDetector {
  readonly sessionId: string;
  private readonly window: RideFtpTest['window'];
  private rideFtp: number | undefined;

  private ramp: Ramp | undefined;
  private rampState: RampState = 'before';
  private step: StepAt | undefined;
  private previousStep: StepAt | undefined;
  private scale = 1;
  private lowSince: number | undefined;
  private estimate:
    | { readonly offset: number; readonly map: number; readonly ftp: number }
    | undefined;

  private running = false;
  private at: number;
  private power: number | undefined;
  private rideMs = 0;
  private secondEnd = 1000;
  private second = { sum: 0, ms: 0 };
  private readonly seconds: number[] = [];
  private run = 0;
  private windowSum = 0;
  private best: number | undefined;

  constructor(sessionId: string, now: number, options: DetectorOptions) {
    this.sessionId = sessionId;
    this.at = now;
    this.window = options.window;
    this.ramp = options.workout ? rampOf(options.workout) : undefined;
  }

  setRideFtp(ftp: number | undefined): void {
    this.rideFtp = ftp;
  }

  /**
   * The ride's workout changed: a ramp test loaded mid-ride starts fresh; leaving a running ramp
   * ends it at once and keeps its result, as switching to a cool-down after an ended ramp does.
   */
  setWorkout(workout: Workout | undefined, now: number): void {
    this.advance(now);
    const next = workout ? rampOf(workout) : undefined;
    if (next) {
      this.ramp = next;
      this.rampState = 'before';
      this.step = undefined;
      this.previousStep = undefined;
      this.lowSince = undefined;
      this.estimate = undefined;
      this.scale = 1;
      return;
    }
    if (this.rampState === 'running') {
      this.endRamp(this.lowSince ?? now);
    } else if (this.rampState === 'before') {
      this.ramp = undefined;
      this.step = undefined;
      this.previousStep = undefined;
      this.lowSince = undefined;
      this.estimate = undefined;
      this.scale = 1;
    }
  }

  /** The ride runs from `now` on, or stands still: standing still ends a running ramp. */
  setRunning(running: boolean, now: number): void {
    this.advance(now);
    if (!running) this.endRamp(this.lowSince ?? now);
    this.running = running;
  }

  /** `workout.step-changed`: `index` in the unrolled timeline, `startedAt` on the ride's clock. */
  stepChanged(index: number, startedAt: number): void {
    const ramp = this.ramp;
    if (!ramp || this.rampState === 'ended') return;
    const offset = index - ramp.firstIndex;
    const inRamp = offset >= 0 && offset < ramp.steps.length;
    if (this.rampState === 'running' && this.step) {
      const held = (startedAt - this.step.startedAt) / 1000;
      // Skipped (left early, or onto anything but the next step), or the ramp is over.
      if (!inRamp || offset !== this.step.offset + 1 || held < ramp.stepSeconds - 0.5) {
        this.endRamp(this.lowSince ?? startedAt);
        return;
      }
    }
    if (!inRamp) return;
    this.rampState = 'running';
    this.previousStep = this.step;
    this.step = { offset, startedAt };
    // A rider below the target stays below it into the next step: only a reading clears it.
  }

  /** `workout.halt-changed`: a halt in a ramp step ends the ramp. */
  halted(state: 'running' | 'halted' | 'countdown', now: number): void {
    if (state !== 'running' && this.rampState === 'running') this.endRamp(this.lowSince ?? now);
  }

  /** The workout's intensity, 100 % as planned. */
  setIntensity(percent: number): void {
    if (this.rampState !== 'ended') this.scale = percent / 100;
  }

  setPower(watts: number | undefined, now: number): void {
    this.advance(now);
    this.power = watts;
    if (watts === undefined || this.rampState !== 'running' || !this.ramp || !this.step) return;
    const target = (this.ramp.steps[this.step.offset]?.watts ?? 0) * this.scale;
    if (watts < FTP_TEST.lowShare * target) this.lowSince ??= now;
    else this.lowSince = undefined;
  }

  /** Brings everything up to `now`: the live estimate and the seconds of sustained power. */
  advance(now: number): void {
    if (this.running) {
      let left = Math.max(0, now - this.at);
      while (left > 0) {
        const chunk = Math.min(left, this.secondEnd - this.rideMs);
        if (this.power !== undefined) {
          this.second.sum += this.power * chunk;
          this.second.ms += chunk;
        }
        this.rideMs += chunk;
        left -= chunk;
        if (this.rideMs >= this.secondEnd) this.closeSecond();
      }
    }
    this.at = Math.max(this.at, now);
    if (this.rampState !== 'running') return;
    if (this.lowSince !== undefined && now - this.lowSince >= FTP_TEST.lowMs) {
      this.endRamp(this.lowSince);
      return;
    }
    this.estimateAt(Math.min(now, this.lowSince ?? now));
  }

  summary(): RideFtpTest {
    const ramp = this.rampSummary();
    const sustained =
      this.best === undefined
        ? undefined
        : { watts: this.best, ftp: Math.round(sustainedFtp(this.best, this.window.seconds)) };
    const results = [
      ...(this.rampState === 'ended' && this.estimate
        ? [{ ftp: this.estimate.ftp, method: 'ramp' as const, measured: this.estimate.map }]
        : []),
      ...(sustained
        ? [{ ftp: sustained.ftp, method: 'sustained' as const, measured: sustained.watts }]
        : []),
    ].sort((a, b) => b.ftp - a.ftp);
    const better = results[0];
    const candidate =
      better && better.ftp > 0 && (this.rideFtp === undefined || better.ftp > this.rideFtp)
        ? better
        : undefined;
    return {
      sessionId: this.sessionId,
      ...(this.rideFtp === undefined ? {} : { rideFtp: this.rideFtp }),
      ...(ramp ? { ramp } : {}),
      window: this.window,
      ...(sustained ? { sustained } : {}),
      ...(candidate ? { candidate } : {}),
    };
  }

  private rampSummary(): RideFtpTest['ramp'] {
    if (!this.ramp) return undefined;
    const estimate = this.estimate;
    const watts = this.step ? this.ramp.steps[this.step.offset]?.watts : undefined;
    const target = watts === undefined ? 0 : Math.round(watts * this.scale);
    return {
      state: this.rampState,
      ...(estimate && estimate.ftp > 0
        ? { estimate: estimate.ftp, map: estimate.map, step: estimate.offset + 1 }
        : {}),
      ...(target > 0 ? { target } : {}),
      steps: this.ramp.steps.length,
    };
  }

  private estimateAt(at: number): void {
    const ramp = this.ramp;
    const step =
      this.step && at < this.step.startedAt && this.previousStep ? this.previousStep : this.step;
    if (!ramp || !step) return;
    const next = step === this.previousStep ? this.step?.startedAt : undefined;
    const end = Math.min(at, next ?? at);
    const { map, ftp } = rampEstimate(ramp, step.offset, (end - step.startedAt) / 1000, this.scale);
    this.estimate = { offset: step.offset, map, ftp };
  }

  private endRamp(at: number): void {
    if (this.rampState !== 'running') return;
    this.estimateAt(at);
    this.rampState = 'ended';
    this.lowSince = undefined;
  }

  private closeSecond(): void {
    const value = this.second.ms > 0 ? this.second.sum / this.second.ms : undefined;
    this.second = { sum: 0, ms: 0 };
    this.secondEnd += 1000;
    const size = this.window.seconds;
    if (value === undefined) {
      this.seconds.length = 0;
      this.run = 0;
      this.windowSum = 0;
      return;
    }
    this.seconds.push(value);
    this.run += 1;
    this.windowSum += value;
    if (this.run > size) this.windowSum -= this.seconds[this.seconds.length - 1 - size] as number;
    // Only the window's seconds are needed: drop older ones now and then.
    if (this.seconds.length > 2 * size) this.seconds.splice(0, this.seconds.length - size);
    if (this.run >= size) {
      const mean = this.windowSum / size;
      if (this.best === undefined || mean > this.best) this.best = mean;
    }
  }
}
