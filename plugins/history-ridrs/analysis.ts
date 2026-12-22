// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityAthletePayload,
  type ActivityState,
  type AppFiles,
  activityAthleteEvent,
  activityStateChangedEvent,
  activityTeleportRequestedEvent,
  type MetricReading,
  metricCadenceEvent,
  metricHeartRateEvent,
  metricPowerEvent,
  type PhysicsState,
  type PluginContext,
  physicsStateEvent,
  RECORDING_FORMAT_VERSION,
  type RecordingEvent,
  type RideAnalysis,
  type RideSummary,
  recordingFooterSchema,
  recordingHeaderSchema,
  type TrainerTargetPowerPayload,
  trainerTargetPowerEvent,
  trainingHistoryDetailService,
  trainingHistoryFitService,
  trainingHistoryPeaksService,
  type WorkoutStepChangedPayload,
  workoutFinishedEvent,
  workoutStepChangedEvent,
  worldPositionEvent,
  worldPositionSchema,
} from '@ridrs/contracts';
import { buildActivity, encodeActivity } from '@ridrs/fit';
import { fitPathFor, gunzip, isGzip, readRecording, toBase64 } from '@ridrs/recording';
import { RideTally } from '@ridrs/workout';

class Mean {
  private sum = 0;
  private duration = 0;
  add(value: number | undefined, ms: number) {
    if (value === undefined) return;
    this.duration += ms;
    this.sum += value * ms;
  }
  get value() {
    return this.duration ? this.sum / this.duration : null;
  }
}

function second() {
  return {
    power: new Mean(),
    target: new Mean(),
    heartRate: new Mean(),
    cadence: new Mean(),
    speed: new Mean(),
  };
}

const reading = (value: MetricReading) => (value.status === 'available' ? value.value : undefined);

/** Observe the very same whole active seconds as the live menu. Split a step at the actual
 * transition, even when it happens within a second (skip, ramp, change of intensity or early end). */
export function analyseRide(
  id: string,
  start: number,
  end: number,
  events: Iterable<RecordingEvent>,
  peaksOnly = false,
): RideAnalysis {
  const tracks: RideAnalysis['tracks'] = {
    power: [],
    target: [],
    heartRate: [],
    cadence: [],
    speed: [],
  };
  const intervals: RideAnalysis['intervals'] = [];
  let workout: RideAnalysis['workout'];
  let world: RideAnalysis['world'];
  const positions: RideAnalysis['positions'] = [];
  let running = true;
  let segment = 0;
  let course: RideAnalysis['world'];
  let speed: number | undefined;
  let elapsed = 0;
  let step: { index: number; from: number; target: Mean; actual: Mean } | undefined;
  let bucket = second();
  const flush = () => {
    for (const key of Object.keys(tracks) as (keyof typeof tracks)[])
      tracks[key].push(bucket[key].value);
    bucket = second();
  };
  const finish = () => {
    if (step && elapsed > step.from) {
      intervals.push({
        index: step.index,
        from: step.from,
        to: elapsed,
        target: step.target.value,
        actual: step.actual.value,
      });
    }
    step = undefined;
  };
  const tally = new RideTally(
    id,
    start,
    peaksOnly
      ? undefined
      : (from, ms, power, target, hr, cadence) => {
          elapsed = (from + ms) / 1000;
          bucket.power.add(power, ms);
          bucket.target.add(target, ms);
          bucket.heartRate.add(hr, ms);
          bucket.cadence.add(cadence, ms);
          bucket.speed.add(speed, ms);
          step?.target.add(target, ms);
          step?.actual.add(power, ms);
          if ((from + ms) % 1000 === 0) flush();
        },
  );
  tally.setRunning(true, start);
  for (const { preroll, envelope } of events) {
    if (preroll) continue;
    const { type, payload } = envelope;
    const at = Math.min(end, envelope.timestamp);
    switch (type) {
      case activityStateChangedEvent.id: {
        const state = payload as ActivityState;
        if (state.state === 'idle' || state.sessionId !== id) break;
        running = state.state === 'running';
        tally.setRunning(running, at);
        if (course?.landscape !== state.world?.landscape || course?.route !== state.world?.route) {
          segment++;
          course = state.world;
        }
        if (!world && state.world) {
          const { landscape, route } = state.world;
          world = { landscape, route };
        }
        workout = state.workout?.workout ?? workout;
        break;
      }
      case activityAthleteEvent.id:
        tally.setFtp((payload as ActivityAthletePayload).athlete.ftp);
        break;
      case metricPowerEvent.id:
        tally.setPower(reading(payload as MetricReading), at);
        break;
      case metricHeartRateEvent.id:
        tally.setHeartRate(reading(payload as MetricReading), at);
        break;
      case metricCadenceEvent.id:
        tally.setCadence(reading(payload as MetricReading), at);
        break;
      case trainerTargetPowerEvent.id:
        tally.setTargetPower((payload as TrainerTargetPowerPayload).watts ?? undefined, at);
        break;
      case activityTeleportRequestedEvent.id:
        segment++;
        break;
      case worldPositionEvent.id: {
        if (!running || peaksOnly) break;
        const point = worldPositionSchema.safeParse(payload);
        if (!point.success) break;
        tally.advance(at);
        const { latitude, longitude } = point.data;
        positions.push({ second: elapsed, latitude, longitude, segment });
        break;
      }
      case physicsStateEvent.id: {
        const physics = payload as PhysicsState;
        tally.advance(at);
        speed = physics.speed * 3.6;
        tally.setRoad(physics.distance, physics.road.gradient);
        break;
      }
      case workoutStepChangedEvent.id:
        tally.advance(at);
        finish();
        step = {
          index: (payload as WorkoutStepChangedPayload).index,
          from: elapsed,
          target: new Mean(),
          actual: new Mean(),
        };
        break;
      case workoutFinishedEvent.id:
        tally.advance(at);
        finish();
        break;
    }
  }
  tally.advance(end);
  if (!Number.isInteger(elapsed)) flush();
  finish();
  return { summary: tally.summary(), tracks, positions, intervals, world, workout };
}

// Sealed JSONL can contain hundreds of thousands of high-frequency physics and device samples.
// Keep only one parsed line at a time. Comparing peaks needs just power and pause transitions.
function* rideEvents(text: string, peaksOnly: boolean): Generator<RecordingEvent> {
  const types = [
    activityStateChangedEvent,
    metricPowerEvent,
    ...(peaksOnly
      ? []
      : [
          activityAthleteEvent,
          activityTeleportRequestedEvent,
          metricHeartRateEvent,
          metricCadenceEvent,
          trainerTargetPowerEvent,
          physicsStateEvent,
          worldPositionEvent,
          workoutStepChangedEvent,
          workoutFinishedEvent,
        ]),
  ];
  const wanted = new Set<string>(types.map((event) => event.id));
  const markers = types.map((event) => `"${event.id}"`);
  for (const [line] of text.matchAll(/[^\n]+/g)) {
    if (!markers.some((marker) => line.includes(marker))) continue;
    const event = JSON.parse(line) as RecordingEvent;
    if (event.kind === 'event' && wanted.has(event.envelope.type)) {
      if (!Number.isFinite(event.envelope.timestamp)) throw new Error('Invalid event time');
      yield event;
    }
  }
}

export function provideAnalysis(
  ctx: PluginContext,
  storage: AppFiles,
  files: ReadonlyMap<string, string>,
) {
  const peaks = new Map<string, RideSummary['peakPower']>();
  function fileOf(id: string) {
    const file = files.get(id);
    if (!file) throw new Error('No local recording for this ride');
    return file;
  }
  async function load(id: string, peaksOnly: boolean) {
    const file = fileOf(id);
    const bytes = await storage.read(file);
    const text = new TextDecoder().decode(isGzip(bytes) ? await gunzip(bytes) : bytes).trimEnd();
    const header = recordingHeaderSchema.parse(JSON.parse(text.slice(0, text.indexOf('\n'))));
    const footer = recordingFooterSchema.parse(JSON.parse(text.slice(text.lastIndexOf('\n') + 1)));
    if (
      header.formatVersion > RECORDING_FORMAT_VERSION ||
      header.sessionId !== id ||
      footer.endedAt < header.startedAt
    )
      throw new Error('Invalid ride');
    const result = analyseRide(
      id,
      header.startedAt,
      footer.endedAt,
      rideEvents(text, peaksOnly),
      peaksOnly,
    );
    peaks.set(file, result.summary.peakPower);
    return result;
  }
  ctx.services.provide(trainingHistoryDetailService, ({ id }) => load(id, false));
  ctx.services.provide(trainingHistoryPeaksService, async ({ id }) => {
    const file = fileOf(id);
    if (!peaks.has(file)) await load(id, true);
    return { peaks: peaks.get(file) };
  });
  ctx.services.provide(trainingHistoryFitService, async ({ id }) => {
    const file = fileOf(id);
    let bytes: Uint8Array;
    try {
      bytes = await storage.read(fitPathFor(file));
    } catch {
      bytes = encodeActivity(buildActivity(await readRecording(await storage.read(file))));
    }
    return { data: toBase64(bytes) };
  });
}
