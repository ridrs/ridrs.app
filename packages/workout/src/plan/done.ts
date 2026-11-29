// SPDX-License-Identifier: AGPL-3.0-or-later

import { type CompletedWorkout, DEFAULT_PROVIDER } from '@ridrs/contracts';

/*
 * Which rides did which plans (ADR 0076, ADR 0116, ADR 0123): the Training area lists a plan that
 * was ridden once, as its ride, and the next ride lets a done plan go. Both use these rules, so
 * the two never disagree.
 */

/** Rides this close in time, of the same sport, are one ride seen by two providers. */
const SAME_RIDE_MS = 5 * 60_000;

/** The external ids of the rides recorded by ridrs: the sessions of `training.history` of ridrs. */
export type RidrsSessions = ReadonlySet<string>;

const NO_SESSIONS: RidrsSessions = new Set();

/** The rides of ridrs among `sources`, by their session ids (ADR 0116). */
export function ridrsSessions(sources: readonly RideSource[]): RidrsSessions {
  return new Set(
    sources
      .filter((source) => source.provider === DEFAULT_PROVIDER)
      .flatMap((source) =>
        source.rides.flatMap((ride) => (ride.externalId === undefined ? [] : [ride.externalId])),
      ),
  );
}

/**
 * Whether two providers' rides are one ride (ADR 0116): the same session id, or the same sport
 * started within five minutes. A ride recorded elsewhere reaches each provider with an external id
 * of its own, so those ids may differ; two sessions of ridrs are two rides however close they are.
 */
export const sameRide = (
  a: CompletedWorkout,
  b: CompletedWorkout,
  sessions: RidrsSessions,
): boolean => {
  if (a.externalId !== undefined && a.externalId === b.externalId) return true;
  const session = (ride: CompletedWorkout) =>
    ride.externalId !== undefined && sessions.has(ride.externalId);
  if (session(a) && session(b)) return false;
  return (
    a.sport === b.sport &&
    a.startedAt !== undefined &&
    b.startedAt !== undefined &&
    Math.abs(a.startedAt - b.startedAt) < SAME_RIDE_MS
  );
};

/** The rides of one provider of `training.history`, and whether it deletes them. */
export interface RideSource {
  readonly provider: string;
  readonly writable: boolean;
  readonly rides: readonly CompletedWorkout[];
}

/**
 * The rides of every provider as one list, oldest first (ADR 0076). A ride two providers know
 * is listed once, with what the richer of the two (the one with a training load) has, and the
 * session id of either. `sessions` are the rides of ridrs, which stay apart (ADR 0116).
 */
export function mergeCompleted(
  lists: readonly (readonly CompletedWorkout[])[],
  sessions: RidrsSessions = NO_SESSIONS,
): CompletedWorkout[] {
  const merged: CompletedWorkout[] = [];
  for (const ride of lists.flat()) {
    const at = merged.findIndex((known) => sameRide(known, ride, sessions));
    const known = merged[at];
    if (known === undefined) {
      merged.push(ride);
      continue;
    }
    const [richer, other] =
      ride.trainingLoad !== undefined && known.trainingLoad === undefined
        ? [ride, known]
        : [known, ride];
    merged[at] = {
      ...other,
      ...richer,
      ...((richer.externalId ?? other.externalId)
        ? { externalId: richer.externalId ?? other.externalId }
        : {}),
    } as CompletedWorkout;
  }
  return merged.sort(
    (a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0) || a.date.localeCompare(b.date),
  );
}

/** A planned workout as the matching of a day sees it. */
export interface PlannedOfDay {
  readonly key: string;
  /** The entry's provider and id: a ride that names them (`ride.planned`) is paired by them. */
  readonly provider?: string;
  readonly id?: string;
  readonly title: string;
  readonly durationSeconds?: number;
  readonly trainingLoad?: number;
  readonly pending?: true;
}

/** "Sweet Spot 3x12" for "sweet spot 3×12 ": names compared by what they say. */
const normalName = (name: string) =>
  name
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** How far apart two values may be, relatively, and still be the same workout. */
const DURATION_TOLERANCE = 0.1;
const LOAD_TOLERANCE = 0.15;

const near = (a: number | undefined, b: number | undefined, tolerance: number) =>
  a !== undefined &&
  b !== undefined &&
  a > 0 &&
  b > 0 &&
  Math.abs(a - b) <= tolerance * Math.max(a, b);

/** A ride done as a plan of its day: by its name, or by its duration and load where both are known. */
const ridden = (plan: PlannedOfDay, ride: CompletedWorkout): boolean =>
  (normalName(plan.title) !== '' && normalName(plan.title) === normalName(ride.name)) ||
  (near(plan.durationSeconds, ride.durationSeconds, DURATION_TOLERANCE) &&
    near(plan.trainingLoad, ride.trainingLoad, LOAD_TOLERANCE));

/**
 * The rides of a day paired with the plans of the same day they did: a plan that was ridden is
 * listed once, as a done ride (ADR 0076). A ride that names its planned entry (`planned`) is
 * paired with that entry first, then by its name, then by its duration and load; each plan and each ride is paired at most once, and a plan not yet kept by its
 * provider is never paired.
 */
export function matchDone<P extends PlannedOfDay>(
  plans: readonly P[],
  rides: readonly CompletedWorkout[],
): { readonly open: P[]; readonly done: { readonly ride: CompletedWorkout; readonly plan?: P }[] } {
  const taken = new Set<string>();
  const pairs = new Map<string, P>();
  for (const by of ['entry', 'name', 'likeness'] as const) {
    for (const ride of rides) {
      if (pairs.has(ride.id)) continue;
      const plan = plans.find(
        (candidate) =>
          !candidate.pending &&
          !taken.has(candidate.key) &&
          (by === 'entry'
            ? ride.planned !== undefined &&
              candidate.provider === ride.planned.provider &&
              candidate.id === ride.planned.id
            : by === 'name'
              ? normalName(candidate.title) === normalName(ride.name) &&
                normalName(ride.name) !== ''
              : ridden(candidate, ride)),
      );
      if (plan) {
        taken.add(plan.key);
        pairs.set(ride.id, plan);
      }
    }
  }
  return {
    open: plans.filter((plan) => !taken.has(plan.key)),
    done: rides.map((ride) => {
      const plan = pairs.get(ride.id);
      return plan ? { ride, plan } : { ride };
    }),
  };
}
