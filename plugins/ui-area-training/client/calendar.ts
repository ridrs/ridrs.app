// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type CompletedWorkout,
  DEFAULT_PROVIDER,
  type LibraryWorkout,
  type PlannedWorkout,
  type Workout as CanonicalWorkout,
} from '@ridrs/contracts';

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export type EntryKind = 'workout' | 'rest' | 'note' | 'outdoor';

/** One entry of this week's calendar. Placeholders of the early alpha: one week, no dates kept. */
export interface Entry {
  readonly id: string;
  readonly day: Weekday;
  readonly kind: EntryKind;
  readonly title: string;
  /** The library workout a workout entry was dropped from; its steps follow that workout. */
  readonly library?: { readonly from: string; readonly workoutId: string };
}

/** The calendar and the states before its last changes, newest last, so Undo survives a restart. */
export interface Calendar {
  readonly entries: readonly Entry[];
  readonly undo: readonly (readonly Entry[])[];
}

/** How many changes Undo can take back. */
export const UNDO_DEPTH = 10;

export const FIRST_WEEK: Calendar = {
  entries: [
    { id: 'seed-1', day: 'Tuesday', kind: 'workout', title: 'Sweet Spot 3×12' },
    { id: 'seed-2', day: 'Thursday', kind: 'workout', title: 'VO2 Max 5×4' },
    { id: 'seed-3', day: 'Saturday', kind: 'workout', title: 'Endurance 90' },
    { id: 'seed-4', day: 'Sunday', kind: 'outdoor', title: 'Outdoor ride' },
  ],
  undo: [],
};

const change = (calendar: Calendar, entries: readonly Entry[]): Calendar => ({
  entries,
  undo: [...calendar.undo, calendar.entries].slice(-UNDO_DEPTH),
});

/** Adds an entry with an id that no entry of the calendar has yet. */
export function addEntry(calendar: Calendar, entry: Omit<Entry, 'id'>): Calendar {
  const taken = new Set(calendar.entries.map((e) => e.id));
  let n = calendar.entries.length + calendar.undo.length + 1;
  while (taken.has(`entry-${n}`)) n += 1;
  return change(calendar, [...calendar.entries, { ...entry, id: `entry-${n}` }]);
}

export function removeEntry(calendar: Calendar, id: string): Calendar {
  return change(
    calendar,
    calendar.entries.filter((entry) => entry.id !== id),
  );
}

/** Moves an entry to another day of the week. */
export function moveEntry(calendar: Calendar, id: string, day: Weekday): Calendar {
  return change(
    calendar,
    calendar.entries.map((entry) => (entry.id === id ? { ...entry, day } : entry)),
  );
}

/** The calendar before its last change; unchanged without one. */
export function undo(calendar: Calendar): Calendar {
  const previous = calendar.undo.at(-1);
  return previous ? { entries: previous, undo: calendar.undo.slice(0, -1) } : calendar;
}

/** Today's weekday in the local time zone. */
export function weekdayOf(date: Date): Weekday {
  return WEEKDAYS[(date.getDay() + 6) % 7] ?? 'Monday';
}

/** The date of a weekday in the week that holds `today` (`YYYY-MM-DD`), Monday first. */
export function weekDate(day: Weekday, today: string): string {
  const [year = 0, month = 1, d = 1] = today.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, d));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + WEEKDAYS.indexOf(day));
  return date.toISOString().slice(0, 10);
}

/** The date `days` after (or before) a date, both `YYYY-MM-DD`. */
export function addDays(date: string, days: number): string {
  const [year = 0, month = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, d + days)).toISOString().slice(0, 10);
}

/** The rider's local date, `YYYY-MM-DD`. */
export function localToday(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** The libraries as the `training.library` state has them: what the entries' links are resolved in. */
export type Libraries = ReadonlyMap<string, { readonly data?: { readonly workouts: readonly LibraryWorkout[] } }>;

/**
 * The workouts of the calendar as the data type `training.calendar` has them (ADR 0075): the
 * entries of kind workout, each on its day of the week that holds `today` (`YYYY-MM-DD`, Monday
 * first), from today on. Rest days, notes and outdoor rides are no planned workouts, nor are the
 * sample entries the area starts with (`FIRST_WEEK`): the rider did not plan them. An entry
 * dropped from a library card keeps its link: it has the steps, name and length of that library
 * workout as it is now (edits follow, structured-workouts.md section 10), and the link as
 * `library`. An entry without a link, or whose workout the libraries do not have (yet), has no steps.
 */
export function plannedWorkouts(
  entries: readonly Entry[],
  today: string,
  libraries: Libraries = new Map(),
): PlannedWorkout[] {
  const samples = new Set(FIRST_WEEK.entries.map((entry) => entry.id));
  return entries
    .filter((entry) => entry.kind === 'workout' && !samples.has(entry.id))
    .map((entry) => ({ entry, date: weekDate(entry.day, today) }))
    .filter(({ date }) => date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ entry, date }): PlannedWorkout => {
      const link = entry.library;
      const source = link
        ? libraries.get(link.from)?.data?.workouts.find((workout) => workout.id === link.workoutId)
        : undefined;
      return {
        id: entry.id,
        date,
        name: source?.name ?? entry.title,
        sport: 'ride',
        ...(source?.durationSeconds === undefined ? {} : { durationSeconds: source.durationSeconds }),
        ...(source?.trainingLoad === undefined ? {} : { trainingLoad: source.trainingLoad }),
        steps: source ? [...source.steps] : [],
        ...(link ? { library: { from: link.from, workoutId: link.workoutId } } : {}),
      };
    });
}

/**
 * An id for a workout added to the library of ridrs: its name as a slug, made unique among the
 * ids the library has (`taken`), so the copy never replaces a workout.
 */
export function newWorkoutId(name: string, taken: ReadonlySet<string>): string {
  const slug =
    name
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workout';
  if (!taken.has(slug)) return slug;
  let n = 2;
  while (taken.has(`${slug}-${n}`)) n += 1;
  return `${slug}-${n}`;
}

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
      .flatMap((source) => source.rides.flatMap((ride) => (ride.externalId === undefined ? [] : [ride.externalId]))),
  );
}

/**
 * Whether two providers' rides are one ride (ADR 0116): the same session id, or the same sport
 * started within five minutes. A ride recorded elsewhere reaches each provider with an external id
 * of its own, so those ids may differ; two sessions of ridrs are two rides however close they are.
 */
const sameRide = (a: CompletedWorkout, b: CompletedWorkout, sessions: RidrsSessions): boolean => {
  if (a.externalId !== undefined && a.externalId === b.externalId) return true;
  const session = (ride: CompletedWorkout) => ride.externalId !== undefined && sessions.has(ride.externalId);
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
 * What deleting the listed ride `ride` (one of `mergeCompleted`) takes: its id at each provider
 * that has it. None when a provider that has it cannot delete it: the ride would stay listed.
 */
export function rideRemovals(
  ride: CompletedWorkout,
  sources: readonly RideSource[],
  sessions: RidrsSessions = ridrsSessions(sources),
): { readonly provider: string; readonly id: string }[] | undefined {
  const removals: { provider: string; id: string }[] = [];
  for (const source of sources) {
    const known = source.rides.filter((other) => other.id === ride.id || sameRide(other, ride, sessions));
    if (known.length === 0) continue;
    if (!source.writable) return undefined;
    removals.push(...known.map((other) => ({ provider: source.provider, id: other.id })));
  }
  return removals.length > 0 ? removals : undefined;
}

/**
 * Where an entry of the calendar can be dragged: one of today or a day ahead moves to another
 * such day, as does a workout of a day that has passed that was not ridden (a skipped one). A
 * rest day, a note or an outdoor ride of a day that has passed keeps its day: it only goes into
 * the bin, as does a ride done.
 */
export const onlyIntoBin = (kind: EntryKind, past: boolean): boolean => past && kind !== 'workout';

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
    const [richer, other] = ride.trainingLoad !== undefined && known.trainingLoad === undefined ? [ride, known] : [known, ride];
    merged[at] = { ...other, ...richer, ...(richer.externalId ?? other.externalId ? { externalId: richer.externalId ?? other.externalId } : {}) } as CompletedWorkout;
  }
  return merged.sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0) || a.date.localeCompare(b.date));
}

/** What a day of the calendar lists: an entry of the chosen calendar. */
export interface PlannedItem {
  readonly id: string;
  /** What the list keys the entry by: a planned workout keeps the key of its pending entry, so the one entry updates in place. */
  readonly key: string;
  readonly kind: EntryKind;
  readonly title: string;
  readonly detail?: string;
  /** What the matching of a day with its rides compares, where the provider has it. */
  readonly durationSeconds?: number;
  readonly trainingLoad?: number;
  /** The provider whose calendar holds the entry: a ride that names its planned entry is paired by it. */
  readonly provider?: string;
  /** What the calendar draws as a micro chart: the workout's structure, when the provider has it. */
  readonly chart?: CanonicalWorkout;
  /** Shown at once, not yet taken by the calendar's provider. */
  readonly pending?: true;
}

/** A plan or a move the rider made, shown at once until the calendar's provider has it. */
export interface Pending {
  readonly key: number;
  readonly date: string;
  readonly title: string;
  /** The entry being moved; none for a plan. */
  readonly moving?: string;
  /** The ids the provider's calendar held on the date when a plan was made: a new one is the plan's entry. */
  readonly before?: readonly string[];
}

type Listed = { readonly id: string; readonly date: string; readonly name: string };

/** The entry of the provider's calendar that a change is about, once it is there. */
export function arrivedEntry(change: Pending, workouts: readonly Listed[]): Listed | undefined {
  return change.moving !== undefined
    ? workouts.find((workout) => workout.id === change.moving && workout.date === change.date)
    : workouts.find(
        (workout) => workout.date === change.date && workout.name === change.title && !(change.before ?? []).includes(workout.id),
      );
}

/**
 * The entries of a day with the unanswered changes applied, so a drop shows at once: a plan or a
 * move to this `date` is listed as pending, and an entry being moved is gone from where it was.
 * `claims` gives the entry a plan became (by its id) the key of the pending entry it was: the
 * rider sees one entry that is updated, not one that is replaced.
 */
export function withPending(
  entries: readonly Omit<PlannedItem, 'key'>[],
  date: string,
  pending: readonly Pending[],
  claims: ReadonlyMap<string, string> = new Map(),
): PlannedItem[] {
  const moving = new Set(pending.flatMap((change) => (change.moving === undefined ? [] : [change.moving])));
  return [
    ...entries
      .filter((entry) => !moving.has(entry.id))
      .map((entry): PlannedItem => ({ ...entry, key: claims.get(entry.id) ?? entry.id })),
    ...pending
      .filter((change) => change.date === date)
      .map(
        (change): PlannedItem => ({
          id: change.moving ?? `pending-${change.key}`,
          key: change.moving ?? `pending-${change.key}`,
          kind: 'workout',
          title: change.title,
          pending: true,
        }),
      ),
  ];
}

/** The month `months` after (or before) a month, both `YYYY-MM`. */
export function addMonths(month: string, months: number): string {
  const [year = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(year, m - 1 + months, 1)).toISOString().slice(0, 7);
}

/**
 * The days the large calendar shows for a month (`YYYY-MM`): whole weeks, Monday first, from the
 * week that holds its first day to the week that holds its last.
 */
export function monthDays(month: string): string[] {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const days: string[] = [];
  for (let date = weekDate('Monday', first); date <= weekDate('Sunday', last); date = addDays(date, 1)) {
    days.push(date);
  }
  return days;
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
  a !== undefined && b !== undefined && a > 0 && b > 0 && Math.abs(a - b) <= tolerance * Math.max(a, b);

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
            ? ride.planned !== undefined && candidate.provider === ride.planned.provider && candidate.id === ride.planned.id
            : by === 'name' ? normalName(candidate.title) === normalName(ride.name) && normalName(ride.name) !== '' : ridden(candidate, ride)),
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
