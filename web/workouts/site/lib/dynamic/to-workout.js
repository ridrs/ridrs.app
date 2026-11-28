// SPDX-License-Identifier: AGPL-3.0-or-later
// A resolved dynamic workout as a ridrs workout v1 (docs/formats/ridrs-workout-v1.md), the model the exporters
// of @ridrs/workout take (ADR 0119). Power stays in percent of FTP.

const INTENSITY = { warmup: 'warm-up', cooldown: 'cool-down', rest: 'recovery', main: 'interval' };

function intensityOf(s) {
  if (INTENSITY[s.role] && s.role !== 'main') return INTENSITY[s.role];
  if (s.work) return 'interval';
  return 'active';
}

function range(v) {
  return { low: v, high: v };
}

/** Steps of `resolve()` → a workout with one interval step per resolved step. */
export function toWorkout(steps, { id, name, description }) {
  return {
    format: 'ridrs-workout',
    version: 1,
    id,
    name,
    ...(description ? { description } : {}),
    sport: 'virtual-ride',
    author: 'ridrs',
    license: 'CC-BY-SA-4.0',
    steps: steps.map((s, i) => {
      const p1 = s.p1 ?? s.p0;
      const cadLo = s.cadLo ?? s.cad;
      const cadHi = s.cadHi ?? s.cad;
      return {
        kind: 'interval',
        id: String(i + 1),
        intensity: intensityOf(s),
        duration: { kind: 'time', seconds: s.d },
        effort: {
          kind: 'target',
          primary: { unit: 'percent-ftp', start: range(s.p0), ...(p1 !== s.p0 ? { end: range(p1) } : {}) },
          ...(cadLo !== undefined ? { secondary: [{ unit: 'rpm', start: { low: cadLo, high: cadHi } }] } : {}),
        },
      };
    }),
  };
}
