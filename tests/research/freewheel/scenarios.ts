// SPDX-License-Identifier: AGPL-3.0-or-later

import recording from './amalfi-recording.json' with { type: 'json' };
import gpxStrava from './gpx-windows.json' with { type: 'json' };
import gpxDownloads from './gpx-windows-downloads.json' with { type: 'json' };
import {
  type Intent,
  type Rider,
  type RiderView,
  type Scenario,
  type ScenarioGroup,
  steadySpeed,
} from './model.ts';

/** The ratio of a chainring and a sprocket of the bicycle (Di2 2 x 12, 50/34 x 11 - 34). */
const gear = (front: number, rear: number): number => front / rear;

/** Every gear of the bicycle, easiest first. */
const GEARS: readonly number[] = [
  ...new Set(
    [34, 50].flatMap((front) =>
      [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30, 34].map((rear) => front / rear),
    ),
  ),
].sort((a, b) => a - b);

type Step = readonly [time: number, intent: Intent];

function scheduled(steps: readonly Step[]): Rider {
  return {
    intent(time) {
      let current = (steps[0] as Step)[1];
      for (const [at, intent] of steps) {
        if (time >= at) current = intent;
      }
      return current;
    },
  };
}

const ride = (power: number, ratio: number): Intent => ({ pedal: true, power, gear: ratio });
const coast = (ratio: number): Intent => ({ pedal: false, power: 0, gear: ratio });

/** A road that is `first` for `length` m, then `then`. */
const twoParts =
  (first: number, length: number, then: number) =>
  (distance: number): number =>
    distance < length ? first : then;

const constant = (g: number) => () => g;

/** The gear nearest to the ratio that gives `cadence` rpm at `speed`. */
function gearFor(speed: number, cadence = 90): number {
  const wanted = speed / ((cadence / 60) * 2.105);
  return GEARS.reduce((best, g) => (Math.abs(g - wanted) < Math.abs(best - wanted) ? g : best));
}

/**
 * A rider who shifts in response to what he feels: he keeps his own cadence in a band (a harder
 * gear above `high` rpm, an easier below `low`, one step at most every 4 s). On the road his
 * cadence is the bike's; on the trainer it is what the flywheel and the load make it.
 */
interface Habits {
  readonly power: number;
  readonly low: number;
  readonly high: number;
  /** Coasts when the road falls below this, or the speed is above `coastFast` while it falls. */
  readonly coastBelow: number;
  /** m/s: coasts above this speed while the gradient is below -1.5 %. */
  readonly coastFast: number;
  /** Pedals again when the road is above this or the speed is below `resumeBelow`. */
  readonly resumeAbove: number;
  readonly resumeBelow: number;
  /** W for the first 6 s after resuming: a rider who catches up spins the pedals up hard. */
  readonly catchUp?: number;
}

const HABITS: Habits = {
  power: 190,
  low: 70,
  high: 102,
  coastBelow: -0.045,
  coastFast: 15,
  resumeAbove: -0.015,
  resumeBelow: 7,
};

function respondingRider(speed0: number, habits: Habits): Rider {
  let gearNow = gearFor(speed0);
  let lastShift = Number.NEGATIVE_INFINITY;
  let coasting = false;
  let resumedAt = Number.NEGATIVE_INFINITY;
  return {
    intent(time, view: RiderView) {
      const wasCoasting = coasting;
      if (
        !coasting &&
        (view.gradient < habits.coastBelow ||
          (view.gradient < -0.015 && view.speed > habits.coastFast))
      ) {
        coasting = true;
      } else if (
        coasting &&
        (view.gradient > habits.resumeAbove || view.speed < habits.resumeBelow)
      ) {
        coasting = false;
        resumedAt = time;
      }
      void wasCoasting;
      if (!coasting && time - lastShift >= 4 && view.cadence > 5) {
        const index = GEARS.indexOf(gearNow);
        if (view.cadence > habits.high && index < GEARS.length - 1) {
          gearNow = GEARS[index + 1] as number;
          lastShift = time;
        } else if (view.cadence < habits.low && index > 0) {
          gearNow = GEARS[index - 1] as number;
          lastShift = time;
        }
      }
      if (coasting) {
        return coast(gearNow);
      }
      const catchUp = habits.catchUp !== undefined && time - resumedAt < 6;
      return ride(catchUp ? (habits.catchUp as number) : habits.power, gearNow);
    },
  };
}

interface Spec {
  cadenceDropouts?: readonly (readonly [number, number])[];
  id: string;
  title: string;
  group: ScenarioGroup;
  weight?: number;
  duration: number;
  speed0: number;
  gradientAt: (distance: number) => number;
  steps?: readonly Step[];
  rider?: () => Rider;
  resumes?: readonly number[];
}

function scenario(spec: Spec): Scenario {
  return {
    id: spec.id,
    title: spec.title,
    group: spec.group,
    weight: spec.weight ?? 1,
    duration: spec.duration,
    speed0: spec.speed0,
    gradientAt: spec.gradientAt,
    createRider: spec.rider ?? (() => scheduled(spec.steps ?? [])),
    ...(spec.resumes ? { resumes: spec.resumes } : {}),
    ...(spec.cadenceDropouts ? { cadenceDropouts: spec.cadenceDropouts } : {}),
  };
}

interface Recorded {
  readonly rows: readonly (readonly number[])[];
}

/**
 * A window of the Amalfi ride of 2026-11-15, replayed from the recording: the rider's power and
 * gear as they were, the road by the distance the virtual bike covered then. Circular as a basis
 * (power and gear reacted to the old trainer behaviour, the road is the DEM one with its artefacts),
 * and so weighed little.
 */
function recorded(id: string, title: string, key: keyof typeof recording): Scenario {
  const data = recording[key] as unknown as Recorded;
  const rows = data.rows;
  const times = rows.map((r) => r[0] as number);
  const distance: number[] = [0];
  for (let i = 1; i < rows.length; i += 1) {
    const dt = (times[i] as number) - (times[i - 1] as number);
    distance.push((distance[i - 1] as number) + ((rows[i]?.[5] as number) ?? 0) * dt);
  }
  const at = (t: number) => {
    let i = 0;
    while (i < times.length - 1 && (times[i + 1] as number) <= t) i += 1;
    return rows[i] as readonly number[];
  };
  return {
    id,
    title,
    group: 'amalfi-recording',
    weight: 1,
    duration: (times.at(-1) as number) - 2,
    speed0: (rows[0]?.[5] as number) ?? 5,
    gradientAt: (d) => {
      let i = 0;
      while (i < distance.length - 1 && (distance[i + 1] as number) <= d) i += 1;
      return (rows[i]?.[4] as number) ?? 0;
    },
    createRider: () => ({
      intent(t) {
        const row = at(t);
        const cadence = row[1] as number;
        const power = row[2] as number;
        return {
          pedal: power > 5 || cadence > 20,
          power,
          gear: Math.max(1, row[3] as number),
          surge: false,
        };
      },
    }),
  };
}

type GpxWindows = typeof gpxStrava;

/**
 * A window of a GPX of the Amalfi ride (`videos/amalfi-feedback/amalfi-strava.gpx`: the corrected
 * GPX of the first study is gone, see `extract-gpx.py`), ridden by a rider who responds to the
 * road. 5000 m cover the 240 s at any speed of the study.
 */
function fromGpx(
  source: GpxWindows,
  id: string,
  title: string,
  key: keyof GpxWindows['windows'],
  habits: Habits,
): Scenario {
  const window = source.windows[key] as readonly number[];
  const speed0 = steadySpeed(habits.power, window[0] ?? 0);
  return scenario({
    id,
    title,
    group: 'gpx',
    weight: 1,
    duration: 240,
    speed0,
    gradientAt: (d) => window[Math.min(window.length - 1, Math.max(0, Math.round(d)))] ?? 0,
    rider: () => respondingRider(speed0, habits),
  });
}

const v100 = steadySpeed(100, 0);
const v200 = steadySpeed(200, 0);
const v300 = steadySpeed(300, 0);

function gpxScenarios(source: GpxWindows): Scenario[] {
  return [
    fromGpx(
      source,
      'gpx-descent',
      'GPX: a 5 km descent to -10 %, a rider who coasts',
      'gpx-descent',
      HABITS,
    ),
    fromGpx(source, 'gpx-climb', 'GPX: a climb to 10 %', 'gpx-climb', { ...HABITS, power: 230 }),
    fromGpx(source, 'gpx-rolling', 'GPX: rolling, -9 % to +9 %', 'gpx-rolling', HABITS),
    fromGpx(
      source,
      'gpx-mixed',
      'GPX: mixed, a rider who spins up hard after a coast',
      'gpx-mixed',
      { ...HABITS, catchUp: 450 },
    ),
  ];
}

/** The same four windows from the other candidate for the corrected GPX (`~/Downloads`), as a cross-check. */
export const GPX_CROSS_CHECK: readonly Scenario[] = gpxScenarios(gpxDownloads);
export const GPX_SOURCES = { strava: gpxStrava.source, downloads: gpxDownloads.source } as const;

/** Every situation of the study, in the order of the table. */
export const SCENARIOS: readonly Scenario[] = [
  scenario({
    id: 'flat-100',
    title: 'Flat, 100 W, gear 34x17',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: v100,
    gradientAt: constant(0),
    steps: [[0, ride(100, gear(34, 17))]],
  }),
  scenario({
    id: 'flat-200',
    title: 'Flat, 200 W, gear 50x17',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: v200,
    gradientAt: constant(0),
    steps: [[0, ride(200, gear(50, 17))]],
  }),
  scenario({
    id: 'flat-300',
    title: 'Flat, 300 W, gear 50x15',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: v300,
    gradientAt: constant(0),
    steps: [[0, ride(300, gear(50, 15))]],
  }),
  scenario({
    id: 'flat-long',
    title: 'Flat, 200 W, 150 s, gear 50x17',
    group: 'steady',
    duration: 150,
    speed0: v200,
    gradientAt: constant(0),
    steps: [[0, ride(200, gear(50, 17))]],
  }),
  scenario({
    id: 'flat-long-responding',
    title: 'Flat, 170 W, 150 s, the rider keeps his cadence in a band',
    group: 'steady',
    duration: 150,
    speed0: steadySpeed(170, 0),
    gradientAt: constant(0),
    rider: () => respondingRider(steadySpeed(170, 0), { ...HABITS, power: 170 }),
  }),
  scenario({
    id: 'climb-long',
    title: 'Climb 6 %, 240 W, 150 s, gear 34x21',
    group: 'steady',
    duration: 150,
    speed0: steadySpeed(240, 0.06),
    gradientAt: constant(0.06),
    steps: [[0, ride(240, gear(34, 21))]],
  }),
  scenario({
    id: 'dropout-climb',
    title: 'Climb 6 %, 240 W: the cadence reads 0 for 6 s',
    group: 'steady',
    duration: 90,
    speed0: steadySpeed(240, 0.06),
    gradientAt: constant(0.06),
    steps: [[0, ride(240, gear(34, 21))]],
    cadenceDropouts: [[40, 46]],
  }),
  scenario({
    id: 'dropout-flat',
    title: 'Flat, 200 W: the cadence reads 0 for 6 s',
    group: 'steady',
    duration: 90,
    speed0: v200,
    gradientAt: constant(0),
    steps: [[0, ride(200, gear(50, 17))]],
    cadenceDropouts: [[40, 46]],
  }),
  scenario({
    id: 'climb-4',
    title: 'Climb 4 %, 220 W',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: steadySpeed(220, 0.04),
    gradientAt: constant(0.04),
    steps: [[0, ride(220, gear(50, 21))]],
  }),
  scenario({
    id: 'climb-8',
    title: 'Climb 8 %, 250 W',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: steadySpeed(250, 0.08),
    gradientAt: constant(0.08),
    steps: [[0, ride(250, gear(34, 19))]],
  }),
  scenario({
    id: 'climb-12',
    title: 'Climb 12 %, 280 W',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: steadySpeed(280, 0.12),
    gradientAt: constant(0.12),
    steps: [[0, ride(280, gear(34, 27))]],
  }),
  scenario({
    id: 'grind',
    title: 'Low-cadence grinding, 12 %, 300 W',
    group: 'steady',
    weight: 0.5,
    duration: 40,
    speed0: steadySpeed(300, 0.12),
    gradientAt: constant(0.12),
    steps: [[0, ride(300, gear(34, 14))]],
  }),
  scenario({
    id: 'standing-start',
    title: 'Standing start, 450 W, shift up',
    group: 'start-sprint',
    duration: 30,
    speed0: 0.2,
    gradientAt: constant(0),
    steps: [
      [0, ride(450, gear(34, 21))],
      [6, ride(350, gear(50, 20))],
      [14, ride(250, gear(50, 17))],
    ],
  }),
  scenario({
    id: 'sprint',
    title: 'Sprint, 1000 W at 40 km/h, flat',
    group: 'start-sprint',
    duration: 35,
    speed0: steadySpeed(250, 0),
    gradientAt: constant(0),
    steps: [
      [0, ride(250, gear(50, 17))],
      [5, ride(1000, gear(50, 13))],
      [16, ride(250, gear(50, 13))],
    ],
  }),
  scenario({
    id: 'spin-out',
    title: 'Spinning out in gear 34x34, 800 W',
    group: 'start-sprint',
    duration: 30,
    speed0: 4,
    gradientAt: constant(0),
    steps: [[0, ride(800, gear(34, 34))]],
  }),
  scenario({
    id: 'crest',
    title: 'Climb crest into a descent',
    group: 'transition',
    duration: 60,
    speed0: steadySpeed(250, 0.08),
    gradientAt: twoParts(0.08, 100, -0.08),
    steps: [
      [0, ride(250, gear(34, 19))],
      [27, ride(250, gear(50, 21))],
      [31, ride(200, gear(50, 14))],
      [36, ride(120, gear(50, 11))],
      [45, coast(gear(50, 11))],
    ],
  }),
  scenario({
    id: 'descent-hard',
    title: 'Pedal hard down -10 % in the top gear, 55 km/h',
    group: 'transition',
    duration: 30,
    speed0: 15,
    gradientAt: constant(-0.1),
    steps: [[0, ride(300, gear(50, 11))]],
  }),
  scenario({
    id: 'rolling-kicker',
    title: 'Rolling terrain: descent, then a short kicker',
    group: 'transition',
    duration: 50,
    speed0: 12,
    gradientAt: (d) => (d < 200 ? -0.06 : d < 260 ? 0.1 : 0),
    steps: [
      [0, ride(150, gear(50, 14))],
      [18, ride(150, gear(50, 17))],
      [23, ride(350, gear(50, 25))],
    ],
  }),
  scenario({
    id: 'coast-4',
    title: 'Coast down -4 %, resume at 200 W',
    group: 'coast',
    duration: 45,
    speed0: 7,
    gradientAt: constant(-0.04),
    steps: [
      [0, coast(gear(50, 11))],
      [20, ride(200, gear(50, 11))],
    ],
    resumes: [20],
  }),
  scenario({
    id: 'coast-8',
    title: 'Coast down -8 %, resume at 200 W',
    group: 'coast',
    duration: 45,
    speed0: 7,
    gradientAt: constant(-0.08),
    steps: [
      [0, coast(gear(50, 11))],
      [20, ride(200, gear(50, 11))],
    ],
    resumes: [20],
  }),
  scenario({
    id: 'coast-12',
    title: 'Coast down -12 %, resume at 200 W',
    group: 'coast',
    duration: 45,
    speed0: 7,
    gradientAt: constant(-0.12),
    steps: [
      [0, coast(gear(50, 11))],
      [20, ride(200, gear(50, 11))],
    ],
    resumes: [20],
  }),
  scenario({
    id: 'resume-slow',
    title: 'Coast down -6 %, resume at about 36 km/h',
    group: 'coast',
    duration: 40,
    speed0: 6,
    gradientAt: constant(-0.06),
    steps: [
      [0, coast(gear(50, 14))],
      [6, ride(250, gear(50, 14))],
    ],
    resumes: [6],
  }),
  scenario({
    id: 'resume-fast',
    title: 'Coast down -6 %, resume at about 54 km/h',
    group: 'coast',
    duration: 40,
    speed0: 6,
    gradientAt: constant(-0.06),
    steps: [
      [0, coast(gear(50, 11))],
      [14, ride(250, gear(50, 11))],
    ],
    resumes: [14],
  }),
  scenario({
    id: 'resume-fast-catch-up',
    title: 'Coast down -6 %, resume at about 54 km/h, spinning up hard (500 W)',
    group: 'coast',
    duration: 40,
    speed0: 6,
    gradientAt: constant(-0.06),
    steps: [
      [0, coast(gear(50, 11))],
      [14, ride(500, gear(50, 11))],
      [20, ride(250, gear(50, 11))],
    ],
    resumes: [14],
  }),
  scenario({
    id: 'coast-top-gear',
    title: 'Coast down -8 %, resume at 200 W in the lightest gear',
    group: 'coast',
    duration: 45,
    speed0: 7,
    gradientAt: constant(-0.08),
    steps: [
      [0, coast(gear(50, 11))],
      [14, coast(gear(34, 21))],
      [16, ride(200, gear(34, 21))],
    ],
    resumes: [16],
  }),
  scenario({
    id: 'shift-climb',
    title: 'Shifting up and down on an 8 % climb',
    group: 'shift',
    duration: 45,
    speed0: steadySpeed(250, 0.08),
    gradientAt: constant(0.08),
    steps: [
      [0, ride(250, gear(34, 21))],
      [8, ride(250, gear(34, 19))],
      [16, ride(250, gear(34, 17))],
      [24, ride(250, gear(34, 19))],
      [32, ride(250, gear(34, 23))],
    ],
  }),
  scenario({
    id: 'shift-descent',
    title: 'Shifting up and down on a -6 % descent',
    group: 'shift',
    duration: 45,
    speed0: 11,
    gradientAt: constant(-0.06),
    steps: [
      [0, ride(100, gear(50, 14))],
      [8, ride(100, gear(50, 13))],
      [16, ride(100, gear(50, 11))],
      [26, ride(100, gear(50, 14))],
      [34, ride(150, gear(50, 17))],
    ],
  }),
  scenario({
    id: 'downshift-2',
    title: 'Flat, 250 W at 36 km/h: down two sprockets',
    group: 'shift',
    duration: 60,
    speed0: steadySpeed(250, 0),
    gradientAt: constant(0),
    steps: [
      [0, ride(250, gear(50, 14))],
      [30, ride(250, gear(50, 17))],
    ],
  }),
  scenario({
    id: 'downshift-4',
    title: 'Flat, 330 W at 39 km/h: down four sprockets',
    group: 'shift',
    duration: 60,
    speed0: steadySpeed(330, 0),
    gradientAt: constant(0),
    steps: [
      [0, ride(330, gear(50, 13))],
      [30, ride(330, gear(50, 19))],
    ],
  }),
  scenario({
    id: 'front-shift',
    title: 'Flat, 280 W at 37 km/h: chainring 50 to 34, rear two up',
    group: 'shift',
    duration: 60,
    speed0: steadySpeed(280, 0),
    gradientAt: constant(0),
    steps: [
      [0, ride(280, gear(50, 15))],
      [30, ride(280, gear(34, 17))],
    ],
  }),
  scenario({
    id: 'upshift-climb-crest',
    title: 'Climb 5 %, 260 W: up three sprockets as it flattens',
    group: 'shift',
    duration: 60,
    speed0: steadySpeed(260, 0.05),
    gradientAt: (d) => (d < 150 ? 0.05 : 0.005),
    steps: [
      [0, ride(260, gear(34, 19))],
      [22, ride(260, gear(34, 15))],
      [30, ride(260, gear(50, 17))],
    ],
  }),
  scenario({
    id: 'amalfi-synthetic',
    title: 'Amalfi: -18 % at 76 km/h straight into +8 %',
    group: 'amalfi-synthetic',
    duration: 40,
    speed0: 21,
    gradientAt: twoParts(-0.18, 300, 0.08),
    steps: [
      [0, ride(100, gear(50, 11))],
      [12, coast(gear(50, 11))],
      [14.5, ride(150, gear(34, 17))],
      [17, ride(110, gear(34, 21))],
    ],
    resumes: [14.5],
  }),
  recorded('amalfi-1846', 'Amalfi recording 1815 - 1875 s: the -18 % transition', 'amalfi-18-to-8'),
  recorded('amalfi-2684', 'Amalfi recording 2660 - 2760 s: crest, climb', 'amalfi-2684-2742'),
  recorded('amalfi-556', 'Amalfi recording 536 - 590 s', 'amalfi-556'),
  ...gpxScenarios(gpxStrava),
];

/** Slowing down for a hairpin needs a brake model the app does not have: out of scope. */
export const OUT_OF_SCOPE = ['Slowing down for a hairpin: the app models no braking.'];

/**
 * How much each group counts in the total (they add up to 1). The Amalfi windows are the origin of
 * the complaint but circular (power and gear reacted to the old behaviour, the DEM road has
 * artefacts) and weigh 10 % together; terrain from the corrected GPX ridden by a rider who responds
 * to it weighs twice that; what happens most, steady riding, shifting and coasting, the rest.
 */
export const GROUP_SHARE: Readonly<Record<ScenarioGroup, number>> = Object.freeze({
  steady: 0.15,
  'start-sprint': 0.07,
  transition: 0.15,
  coast: 0.18,
  shift: 0.15,
  gpx: 0.2,
  'amalfi-synthetic': 0.05,
  'amalfi-recording': 0.05,
});
