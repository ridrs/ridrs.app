// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MediaFiles, RouteOffer, VideoInterpolator, VideoRefinement } from '@ridrs/contracts';
import {
  besideControl,
  entryNamed,
  findControl,
  parseRefinement,
  parseTimedTrack,
  planRefinement,
  plausibleTrack,
  REFINE_FILE,
  REFINE_FOLDER,
  type RefinedSegment,
  type RefinedStretch,
} from '@ridrs/ride';

/** What the refiner works with; each is optional where the app may lack it. */
export interface RefinerDeps {
  readonly media: MediaFiles | undefined;
  readonly interpolator: VideoInterpolator | undefined;
  /** Says how far a route's refinement is, or that it has none (`undefined`). */
  readonly publish: (key: string, state: VideoRefinement | undefined) => void;
  /** Asks the route's source to offer its files anew (`route.refresh`). */
  readonly refresh: (key: string) => Promise<void>;
  /**
   * A route has a stretch to compute, `done` + 1 of `of`: the refiner works on it now, or found it
   * while the route waits for its turn. Not said of a route it finds refined before (ADR 0114: the
   * job of a refinement).
   */
  readonly toCompute?: (key: string, step: { readonly done: number; readonly of: number }) => void;
  readonly warn: (message: string, error: unknown) => void;
}

/** Why a refinement stopped without failing: cancelled, or it waits for a ride or the rider's pause to end. */
class Stop extends Error {
  constructor(readonly by: 'cancel' | 'wait') {
    super(by === 'cancel' ? CANCELLED : 'The refinement waits');
  }
}

/** A refinement that cannot be made, with the reason: skipped, not failed. */
class Skip extends Error {}

const CANCELLED = 'The refinement was cancelled';
const NO_INTERPOLATOR = 'This device cannot compute in-between frames';
const NO_WEBM =
  "WebM and Matroska videos get no in-between frames yet: the Mac's media frameworks cannot read them";

/** A stretch's file by its planned time and factor: the same plan finds the same file. */
export const stretchFile = (stretch: RefinedStretch) =>
  `${stretch.from.toFixed(3).padStart(10, '0')}-${stretch.to.toFixed(3).padStart(10, '0')}x${stretch.factor}.mp4`;

/** What a route's refinement has to do, as its folder says it; reading it changes nothing. */
interface Work {
  readonly folder: string;
  readonly video: string;
  readonly videoPath: string;
  /** The stretches of the plan, in order; `kept` where one was computed before. */
  readonly stretches: readonly {
    readonly stretch: RefinedStretch;
    readonly file: string;
    readonly kept: RefinedSegment | undefined;
  }[];
  /** The stretches computed before, those the plan no longer has too. */
  readonly before: readonly RefinedSegment[];
  /** Whether the stretches computed before are as the plan has them, each of the revision it is kept at. */
  readonly settled: boolean;
}

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/**
 * Refines the downloaded video routes one at a time and one stretch at a time (ADR 0110): plans
 * them from their track, has the interpolator compute each stretch not yet done, writes
 * `refine/refine.json` after each and asks the source to offer the new files. It waits while a
 * ride runs and goes on after it; a route the rider paused keeps its place, and those behind it
 * have their turn. While a route is computed, it looks through the routes that wait, for those
 * with something to compute.
 */
export class Refiner {
  private readonly queue: string[] = [];
  private readonly states = new Map<string, VideoRefinement>();
  private running: { key: string; controller: AbortController; cancelled: boolean } | undefined;
  /** The routes the rider paused: they wait in the queue without having their turn. */
  private readonly paused = new Set<string>();
  /** The waiting routes looked through since they joined the queue. */
  private readonly looked = new Set<string>();
  private riding = false;
  private computing = false;
  private disposed = false;
  private pumping = false;
  private looking = false;

  constructor(private readonly deps: RefinerDeps) {}

  /** The routes on offer: those downloaded and new to the refiner join the queue; those gone leave it. */
  offers(entries: ReadonlyMap<string, RouteOffer>): void {
    for (const [key, offer] of entries) {
      const ready =
        offer.kind === 'video' &&
        offer.availability.state === 'ready' &&
        !offer.availability.streamed &&
        offer.availability.files !== undefined;
      if (ready && !this.states.has(key)) this.enqueue(key);
      if (!ready && this.states.has(key)) this.forget(key);
    }
    for (const key of [...this.states.keys()]) if (!entries.has(key)) this.forget(key);
    this.proceed();
  }

  /** Starts a route's refinement again, at the end of the queue. */
  start(key: string): void {
    if (this.running?.key === key || this.queue.includes(key)) return;
    this.enqueue(key);
    this.proceed();
  }

  /** Cancels a route's refinement until it is started again; the stretches done stay. */
  cancel(key: string): void {
    this.paused.delete(key);
    const at = this.queue.indexOf(key);
    if (at >= 0) {
      this.queue.splice(at, 1);
      this.set(key, { status: 'skipped', reason: CANCELLED });
    }
    if (this.running?.key === key) {
      // It may be stopping for a ride or a pause already: then it does not go back into the queue.
      this.running.cancelled = true;
      this.running.controller.abort(new Stop('cancel'));
    }
  }

  /** Stops for good: the running stretch is cancelled, nothing more is said. */
  dispose(): void {
    this.disposed = true;
    this.queue.splice(0);
    this.running?.controller.abort(new Stop('cancel'));
  }

  /** Whether a ride runs or is paused: the refinement waits for its end. */
  ride(active: boolean): void {
    this.riding = active;
    if (active) this.running?.controller.abort(new Stop('wait'));
    else this.proceed();
  }

  /** Pauses a route's refinement until `resume`, whether it waits or is computed. */
  pause(key: string): void {
    if (this.running?.key !== key && !this.queue.includes(key)) return;
    this.paused.add(key);
    if (this.running?.key === key) this.running.controller.abort(new Stop('wait'));
  }

  resume(key: string): void {
    this.paused.delete(key);
    this.proceed();
  }

  isPaused(key: string): boolean {
    return this.paused.has(key);
  }

  private proceed(): void {
    void this.pump();
    void this.look();
  }

  private enqueue(key: string): void {
    this.looked.delete(key);
    this.paused.delete(key);
    this.queue.push(key);
    this.set(key, { status: 'waiting' });
  }

  private forget(key: string): void {
    const at = this.queue.indexOf(key);
    if (at >= 0) this.queue.splice(at, 1);
    if (this.running?.key === key) this.running.controller.abort(new Stop('cancel'));
    this.looked.delete(key);
    this.paused.delete(key);
    this.states.delete(key);
    if (!this.disposed) this.deps.publish(key, undefined);
  }

  private set(key: string, state: VideoRefinement): void {
    if (this.disposed) return;
    this.states.set(key, state);
    this.deps.publish(key, state);
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.riding) {
        const next = this.queue.findIndex((waiting) => !this.paused.has(waiting));
        if (next < 0) return;
        const [key] = this.queue.splice(next, 1) as [string];
        const controller = new AbortController();
        const running = { key, controller, cancelled: false };
        this.running = running;
        try {
          const stretches = await this.refine(key, controller.signal);
          this.set(key, { status: 'done', stretches });
        } catch (error) {
          const reason = controller.signal.reason ?? error;
          if (reason instanceof Stop && reason.by === 'wait' && !running.cancelled) {
            this.queue.unshift(key);
            this.set(key, { status: 'waiting' });
          } else if (reason instanceof Stop) {
            this.set(key, { status: 'skipped', reason: CANCELLED });
          } else {
            this.fail(key, error);
          }
        } finally {
          this.running = undefined;
          this.computing = false;
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  /** Says why a route is not refined: skipped where it cannot be, failed otherwise. */
  private fail(key: string, error: unknown): void {
    if (
      error instanceof Skip ||
      (error instanceof Error && error.message.startsWith(NO_INTERPOLATOR))
    ) {
      this.set(key, { status: 'skipped', reason: error.message });
    } else {
      this.deps.warn(`video-refine: "${key}" could not be refined`, error);
      this.set(key, {
        status: 'failed',
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Looks through the waiting routes while one is computed, as their turn may be long in coming:
   * says which have something to compute, and takes out those that need nothing or cannot be
   * refined. It only reads, so it needs no turn; a ride still comes first.
   */
  private async look(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    try {
      while (!this.riding && this.computing) {
        const key = this.queue.find((waiting) => !this.looked.has(waiting));
        if (key === undefined) return;
        this.looked.add(key);
        const found = await this.work(key).catch((error: unknown) => ({ error }));
        // It may have had its turn, or been cancelled, removed or started again, in the meantime.
        const at = this.queue.indexOf(key);
        if (at < 0 || !this.looked.has(key)) continue;
        if ('error' in found) {
          this.queue.splice(at, 1);
          this.fail(key, found.error);
          continue;
        }
        const done = found.stretches.findIndex(({ kept }) => kept === undefined);
        if (done >= 0) {
          this.deps.toCompute?.(key, { done, of: found.stretches.length });
        } else if (found.settled) {
          this.queue.splice(at, 1);
          this.set(key, { status: 'done', stretches: found.stretches.length });
        }
        // Otherwise only stretches the plan no longer has are to be removed, at its turn.
      }
    } finally {
      this.looking = false;
    }
  }

  /** Reads what the refinement of a route has to do; rejects with a `Skip` where it cannot be made. */
  private async work(key: string): Promise<Work> {
    const { media, interpolator } = this.deps;
    if (!media) throw new Skip('This app has no media storage');
    if (!interpolator) throw new Skip(NO_INTERPOLATOR);
    const folder = `videos/${key}`;
    const read = (path: string) => media.read(`${folder}/${path}`);
    const entries = await media.entries(folder);
    const paths = entries.map((entry) => entry.path);
    const found = await findControl(paths, read);
    if (!found) throw new Skip('The route has no control file that names its video and track');
    const { control } = found;
    const videoPath = entryNamed(paths, besideControl(found.path, control.video));
    const video = entries.find((entry) => entry.path === videoPath);
    if (!video || videoPath === undefined) throw new Skip('The route has no video');
    if (video.stored !== undefined) throw new Skip('Its video lies in route.ride');
    if (/\.(webm|mkv)$/i.test(videoPath)) throw new Skip(NO_WEBM);
    const gpxPath = entryNamed(paths, besideControl(found.path, control.gpx)) as string;

    const { track, repairs } = plausibleTrack(parseTimedTrack(decode(await read(gpxPath))));
    const offset = (control.startFrame - 1) / control.framerate;
    // A jump of the track is a cut of the video or of the GPS: no stretch crosses it.
    const cuts = repairs
      .filter((repair) => repair.kind === 'jump')
      .map((repair) => offset + repair.time);
    const plan = planRefinement({ track, frameRate: control.framerate, offset, cuts });

    // The stretches done before, by their file: kept where the plan still has them.
    let before: readonly RefinedSegment[] = [];
    if (paths.some((path) => path === REFINE_FILE)) {
      try {
        const refinement = parseRefinement(decode(await read(REFINE_FILE)));
        if (refinement.video === control.video) before = refinement.segments;
      } catch {
        // A refinement that does not parse is computed anew.
      }
    }
    // A stretch of an earlier revision is kept where the interpolator says that the video's
    // stretches of that revision would come out the same; it then counts as the current one's.
    const current = interpolator.revision;
    const unchanged = new Map<number, boolean>();
    for (const revision of new Set(before.map((segment) => segment.revision ?? 1))) {
      if (revision < current)
        unchanged.set(
          revision,
          await interpolator.unchangedSince(`${folder}/${videoPath}`, revision),
        );
    }
    const upToDate = (segment: RefinedSegment | undefined): RefinedSegment | undefined => {
      const revision = segment?.revision ?? 1;
      if (!segment || revision >= current) return segment;
      return unchanged.get(revision) ? { ...segment, revision: current } : undefined;
    };
    const stretches = plan.stretches.map((stretch) => {
      const file = stretchFile(stretch);
      const inFolder = paths.includes(`${REFINE_FOLDER}/${file}`);
      return {
        stretch,
        file,
        kept: inFolder ? upToDate(before.find((segment) => segment.file === file)) : undefined,
      };
    });
    const settled =
      before.length === stretches.length &&
      stretches.every(({ kept }) => kept !== undefined && before.includes(kept));
    return { folder, video: control.video, videoPath, stretches, before, settled };
  }

  /** Refines one route; resolves with how many stretches it has. */
  private async refine(key: string, signal: AbortSignal): Promise<number> {
    const { folder, video, videoPath, stretches, before } = await this.work(key);
    // `work` found both; a ride or a pause may have begun while it read.
    const media = this.deps.media as MediaFiles;
    const interpolator = this.deps.interpolator as VideoInterpolator;
    signal.throwIfAborted();
    const done: RefinedSegment[] = [];
    const total = stretches.reduce((sum, { stretch }) => sum + stretch.to - stretch.from, 0);
    let finished = 0;
    let shown = -1;
    const progress = (share: number) => {
      const now = total > 0 ? Math.floor(((finished + share) / total) * 100) / 100 : 1;
      if (now !== shown) {
        shown = now;
        this.set(key, { status: 'refining', progress: Math.min(1, now) });
      }
    };
    progress(0);
    /** Why the stretches that could not be computed failed; they are left out, the video plays there. */
    const failures: unknown[] = [];
    for (const [index, { stretch, file, kept }] of stretches.entries()) {
      if (kept) {
        done.push(kept);
      } else {
        this.deps.toCompute?.(key, { done: index, of: stretches.length });
        this.computing = true;
        void this.look();
        const target = `${folder}/${REFINE_FOLDER}/${file}`;
        const part = `${target}.part`;
        let made: { from: number; to: number } | undefined;
        try {
          made = await interpolator.interpolate(
            {
              video: `${folder}/${videoPath}`,
              from: stretch.from,
              to: stretch.to,
              factor: stretch.factor,
              target: part,
            },
            (share) => progress(share * (stretch.to - stretch.from)),
            signal,
          );
          signal.throwIfAborted();
          await media.move(part, target);
          done.push({
            from: made.from,
            to: made.to,
            factor: stretch.factor,
            file,
            revision: interpolator.revision,
          });
        } catch (error) {
          // Cancelled or a ride began: the whole refinement stops. Any other failure leaves this
          // stretch out, and the next one is computed.
          signal.throwIfAborted();
          if (error instanceof Error && error.message.startsWith(NO_INTERPOLATOR)) throw error;
          failures.push(error);
          this.deps.warn(`video-refine: "${key}" ${stretch.from}–${stretch.to} s left out`, error);
        } finally {
          await media.remove(part);
        }
        if (!made) {
          finished += stretch.to - stretch.from;
          progress(0);
          continue;
        }
        await this.write(folder, video, done);
        await this.deps
          .refresh(key)
          .catch((error: unknown) =>
            this.deps.warn(`video-refine: "${key}" not offered anew`, error),
          );
      }
      finished += stretch.to - stretch.from;
      progress(0);
    }
    // Not one stretch could be computed: the refinement failed, for the reason of the first.
    if (done.length === 0 && failures.length > 0) throw failures[0];
    // The stretches the plan no longer has go.
    for (const segment of before) {
      if (!done.some((kept) => kept.file === segment.file))
        await media.remove(`${folder}/${REFINE_FOLDER}/${segment.file}`);
    }
    const changed = (segment: RefinedSegment, i: number) =>
      segment.file !== before[i]?.file || segment.revision !== before[i]?.revision;
    if (done.length !== before.length || done.some(changed)) {
      await this.write(folder, video, done);
      await this.deps
        .refresh(key)
        .catch((error: unknown) =>
          this.deps.warn(`video-refine: "${key}" not offered anew`, error),
        );
    }
    return done.length;
  }

  private async write(
    folder: string,
    video: string,
    segments: readonly RefinedSegment[],
  ): Promise<void> {
    const sorted = [...segments].sort((a, b) => a.from - b.from);
    const text = `${JSON.stringify({ version: 1, video, segments: sorted }, null, 2)}\n`;
    const media = this.deps.media as MediaFiles;
    // Written beside and moved over: a reader never finds half a file.
    await media.write(`${folder}/${REFINE_FILE}.part`, new TextEncoder().encode(text));
    await media.move(`${folder}/${REFINE_FILE}.part`, `${folder}/${REFINE_FILE}`);
  }
}
