// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GodotView } from '@ridrs/contracts';
import { type Every, GodotViewProvider, type Invoke } from '@ridrs/godot-view';
import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../tests/fixtures/contracts/native-ipc.json' with { type: 'json' };

/** A clock the test turns by hand: `tick` runs every scheduled callback once, then lets them settle. */
function handClock() {
  const callbacks = new Set<() => void>();
  const every: Every = (_interval, callback) => {
    callbacks.add(callback);
    return () => callbacks.delete(callback);
  };
  const tick = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      for (const callback of [...callbacks]) callback();
      await new Promise((settle) => setImmediate(settle));
    }
  };
  return { every, tick, running: () => callbacks.size };
}

/** The app's commands, answering from `answers`; every call is kept. */
function app(answers: Record<string, () => unknown>) {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  const invoke = (async (command: string, args?: Record<string, unknown>) => {
    calls.push([command, args]);
    const answer = answers[command];
    if (!answer) throw new Error(`no command ${command}`);
    return answer();
  }) as Invoke;
  return { invoke, calls };
}

describe('GodotViewProvider', () => {
  let states: GodotView[];
  let clock: ReturnType<typeof handClock>;
  beforeEach(() => {
    states = [];
    clock = handClock();
  });

  it('passes epoch milliseconds, metres, m/s and CSS pixels to the native timetable', async () => {
    const f = fixture.godot;
    let answer: unknown = f.shown;
    const native = app({
      [f.start]: () => undefined,
      [f.timetable]: () => undefined,
      [f.status]: () => answer,
      [f.stop]: () => undefined,
    });
    const view = new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every);
    await view.start('route', { route: 'a' });
    await view.timetable(f.table);
    expect(native.calls[1]).toEqual([f.timetable, f.table]);
    await clock.tick();
    expect(states.at(-1)).toEqual({ ...f.shown, scene: 'route' });
    answer = f.failed;
    await clock.tick();
    expect(states.at(-1)).toEqual({ ...f.failed, scene: 'route' });
    expect(clock.running()).toBe(0);
    await view.stop();
    expect(native.calls.at(-1)?.[0]).toBe(f.stop);
  });

  it('ignores a late failure of another start of the same scene', async () => {
    let fail = () => {};
    const native = app({
      godot_view_start: () => undefined,
      godot_view_stop: () => undefined,
      godot_view_status: () =>
        new Promise((resolve) => {
          fail = () => resolve({ state: 'failed', reason: 'previous route' });
        }),
    });
    const view = new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every);
    await view.start('route', { route: 'a' });
    await clock.tick();
    await view.stop();
    await view.start('route', { route: 'b' });
    fail();
    await new Promise((resolve) => setImmediate(resolve));
    expect(states.at(-1)).toEqual({ state: 'starting', scene: 'route' });
    expect(clock.running()).toBe(1);
    view.dispose();
  });

  it('does not resume polling when a start resolves after disposal', async () => {
    let finish = () => {};
    const native = app({
      godot_view_start: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const view = new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every);
    const start = view.start('route', {});
    view.dispose();
    finish();
    await start;
    expect(states).toEqual([]);
    expect(clock.running()).toBe(0);
  });

  it('is unavailable, with the reason, where the app has no Godot', async () => {
    const native = app({
      godot_view_available: () => {
        throw 'Godot is not on this device';
      },
    });
    await new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every).mount();
    expect(states).toEqual([{ state: 'unavailable', reason: 'Godot is not on this device' }]);
  });

  it('starts, then shows the scene once its picture is in the window', async () => {
    let status = 'starting';
    const native = app({
      godot_view_available: () => undefined,
      godot_view_start: () => undefined,
      godot_view_status: () => ({ state: status }),
    });
    const view = new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every);
    await view.mount();
    await view.start('route', { route: 'media://route.gpx' });
    expect(native.calls).toContainEqual([
      'godot_view_start',
      { scene: 'route', files: { route: 'media://route.gpx' } },
    ]);
    await clock.tick();
    status = 'shown';
    await clock.tick();
    expect(states).toEqual([
      { state: 'idle' },
      { state: 'starting', scene: 'route' },
      { state: 'shown', scene: 'route' },
    ]);
    view.dispose();
  });

  it('fails with the reason when Godot stops', async () => {
    const native = app({
      godot_view_start: () => undefined,
      godot_view_status: () => ({ state: 'failed', reason: 'Godot stopped (exit status: 1)' }),
    });
    const view = new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every);
    await view.start('route', { route: 'media://route.gpx' });
    await clock.tick(3);
    expect(states.at(-1)).toEqual({
      state: 'failed',
      scene: 'route',
      reason: 'Godot stopped (exit status: 1)',
    });
    expect(native.calls.filter(([command]) => command === 'godot_view_status')).toHaveLength(1);
    expect(clock.running()).toBe(0);
  });

  it('passes timetables on only while a scene runs, and is idle once stopped', async () => {
    const native = app({
      godot_view_start: () => undefined,
      godot_view_status: () => ({ state: 'starting' }),
      godot_view_timetable: () => undefined,
      godot_view_stop: () => undefined,
    });
    const view = new GodotViewProvider(native.invoke, (s) => states.push(s), clock.every);
    const table = (distance: number) => ({
      segments: [{ from: 1000, distance, rate: 8 }],
      to: 1150,
      frame: { x: 0, y: 0, width: 800, height: 600 },
    });
    await view.timetable(table(10));
    await view.start('route', { route: 'media://route.gpx' });
    await view.timetable(table(450));
    await view.stop();
    await view.timetable(table(460));
    expect(native.calls.filter(([command]) => command === 'godot_view_timetable')).toEqual([
      ['godot_view_timetable', table(450)],
    ]);
    expect(states.at(-1)).toEqual({ state: 'idle' });
  });
});

it.each([0, 1])('keeps the other window live after closing window %i', async (first) => {
  const clock = handClock();
  const states: GodotView[][] = [[], []];
  const views = states.map(
    (log) =>
      new GodotViewProvider(
        app({
          godot_view_available: () => undefined,
          godot_view_start: () => undefined,
          godot_view_stop: () => undefined,
          godot_view_status: () => ({ state: 'shown' }),
        }).invoke,
        (s) => log.push(s),
        clock.every,
      ),
  );
  await Promise.all(views.map((view) => view.start('route', { route: 'a' }, true)));
  await views[first]?.stop();
  await clock.tick();
  expect(states[first]?.at(-1)?.state).toBe('idle');
  expect(states[1 - first]?.at(-1)?.state).toBe('shown');
  expect(clock.running()).toBe(1);
  await views[1 - first]?.stop();
  expect(clock.running()).toBe(0);
});

it('ignores a previous route still checking Godot when the next one starts', async () => {
  const clock = handClock();
  let release = () => {};
  let first = true;
  const native = app({
    godot_view_available: () => {
      if (first) {
        first = false;
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    },
    godot_view_start: () => undefined,
  });
  const client = new GodotViewProvider(native.invoke, () => {}, clock.every);
  const old = client.start('route', { route: 'old' }, true);
  await client.start('route', { route: 'new' }, true);
  release();
  await old;
  expect(native.calls.filter(([cmd]) => cmd === 'godot_view_start')).toEqual([
    ['godot_view_start', { scene: 'route', files: { route: 'new' } }],
  ]);
  client.dispose();
});
