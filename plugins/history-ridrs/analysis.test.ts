// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RecordingEvent } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { analyseRide } from './analysis.ts';

function event(timestamp: number, type: string, payload: unknown, preroll = false): RecordingEvent {
  return {
    kind: 'event',
    seq: 1,
    preroll,
    envelope: { timestamp, type, payload, id: 'a', source: 'test' },
  };
}
const power = (at: number, value?: number) =>
  event(
    at,
    'metric.power',
    value === undefined ? { status: 'unavailable' } : { status: 'available', value },
  );

describe('analysis of sealed rides', () => {
  it('uses the active clock for every channel, keeps zero and gaps apart and ignores pre-roll', () => {
    const events = [
      event(-1000, 'metric.heart-rate', { status: 'available', value: 150 }, true),
      power(0, 0),
      event(0, 'metric.cadence', { status: 'available', value: 85 }),
      event(0, 'physics.state', { speed: 10, distance: 0, road: { gradient: 0 } }),
      power(1000),
      power(2000, 300),
      event(2500, 'activity.state-changed', { sessionId: 's', state: 'paused' }),
      event(8500, 'activity.state-changed', { sessionId: 's', state: 'running' }),
      power(8500, 100),
    ];
    const result = analyseRide('s', 0, 9250, events);
    expect(result.summary.rideTimeMs).toBe(3250);
    expect(result.tracks.power).toEqual([0, null, 200, 100]);
    expect(result.tracks.heartRate).toEqual([null, null, null, null]);
    expect(result.tracks.cadence).toEqual([85, 85, 85, 85]);
    expect(result.tracks.speed).toEqual([36, 36, 36, 36]);
    expect(result.intervals).toEqual([]);
    expect(result.summary.peakPower).toBeUndefined();
  });

  it('weights ramp changes and repeated steps, ignoring a skipped step and the free finish', () => {
    const step = (at: number, index: number) =>
      event(at, 'workout.step-changed', { index, stepId: 'same' });
    const target = (at: number, watts: number | null) =>
      event(at, 'trainer.target-power', { watts });
    const events = [
      step(0, 0),
      target(0, 100),
      power(0, 120),
      target(250, 200),
      power(500, 180),
      step(1000, 1),
      step(1000, 2),
      target(1000, null),
      power(1000, 0),
      event(2100, 'workout.finished', {}),
      power(2100, 450),
    ];
    const result = analyseRide('s', 0, 8200, events);
    expect(result.intervals).toEqual([
      { index: 0, from: 0, to: 1, target: 175, actual: 150 },
      { index: 2, from: 1, to: 2.1, target: null, actual: 0 },
    ]);
    expect(result.summary.peakPower?.s5).toBe(450);
    expect(analyseRide('s', 0, 8200, events, true).summary.peakPower).toEqual(
      result.summary.peakPower,
    );
  });

  it('plots only valid running positions on active time and breaks the line at a world switch', () => {
    const fix = (ms: number, latitude = 46) =>
      event(ms, 'world.position', { distance: ms / 100, latitude, longitude: 10 });
    const state = (ms: number, state: string, route: string) =>
      event(ms, 'activity.state-changed', {
        sessionId: 's',
        state,
        world: { landscape: 'course', route },
      });
    const events = [
      state(0, 'running', 'a'),
      fix(500),
      state(1000, 'paused', 'a'),
      fix(2000),
      state(6000, 'running', 'a'),
      fix(6100, 100),
      fix(6250),
      state(7000, 'running', 'b'),
      fix(7200, 44),
      event(7300, 'activity.teleport-requested', { distance: 2 }),
      fix(7500),
    ];
    expect(analyseRide('s', 0, 8000, events).positions).toEqual([
      { second: 0.5, latitude: 46, longitude: 10, segment: 1 },
      { second: 1.25, latitude: 46, longitude: 10, segment: 1 },
      { second: 2.2, latitude: 44, longitude: 10, segment: 2 },
      { second: 2.5, latitude: 46, longitude: 10, segment: 3 },
    ]);
    expect(analyseRide('s', 0, 8000, events, true).positions).toEqual([]);
  });
});
