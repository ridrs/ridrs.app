// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  definePlugin,
  type Job,
  jobCancelService,
  jobDismissService,
  jobIsOver,
  jobState,
  type RouteOffer,
  routeOfferState,
  routeRefreshService,
  storageMediaCapability,
  videoInterpolatorCapability,
  videoRefineService,
  type VideoRefinement,
  videoRefinementState,
} from '@ridrs/contracts';
import { Refiner } from './refiner.ts';

const refiners = new WeakMap<object, Refiner>();

const PREFIX = 'video-refine:';
const CANCELLED = 'The refinement was cancelled';

/** A refinement's job, from its state (ADR 0114); `undefined` where it has none any more. */
function jobOf(
  base: Pick<Job, 'name' | 'step'> & { readonly offerId: string },
  state: VideoRefinement | undefined,
  riding: boolean,
): Job | undefined {
  if (!state) return undefined;
  const { offerId, ...named } = base;
  const job = { kind: 'refine', ...named, meta: { offerId } };
  switch (state.status) {
    case 'waiting':
      return { ...job, status: riding ? 'paused' : 'queued', cancellable: true };
    case 'refining':
      return { ...job, status: 'running', progress: state.progress, cancellable: true };
    case 'done':
      return { ...job, status: 'done', progress: 1, cancellable: false };
    case 'skipped':
      return state.reason === CANCELLED
        ? { ...job, status: 'cancelled', cancellable: false }
        : { ...job, status: 'failed', reason: state.reason, cancellable: false };
    case 'failed':
      return { ...job, status: 'failed', reason: state.reason, cancellable: false };
  }
}

// Refines each downloaded video route with in-between frames where a rider at 100 W would see
// fewer than 30 frames per second (ADR 0110): `storage.media` holds the route, the device's
// `video.interpolate` computes the stretches. App state and services only (rule 13): the
// refinement's course is the key of its offer in `video.refinement`, `video.refine` starts or
// cancels it, and `route.refresh` has the source offer the new files. It waits while a ride runs.
export default definePlugin({
  start(ctx) {
    let offers: ReadonlyMap<string, RouteOffer> = new Map();
    let riding = false;
    // The routes whose refinement is a job, with the stretch it computes: a route is one from the
    // first stretch the refiner computes, not when it finds the route refined before.
    const jobs = new Map<string, { done: number; of: number }>();
    const showJob = (key: string) => {
      const step = jobs.get(key);
      if (!step) return;
      const job = jobOf(
        { offerId: key, name: offers.get(key)?.title ?? key, step },
        ctx.state.get(videoRefinementState, key),
        riding,
      );
      if (job) ctx.state.set(jobState, `${PREFIX}${key}`, job);
      else {
        jobs.delete(key);
        ctx.state.remove(jobState, `${PREFIX}${key}`);
      }
    };
    const refiner = new Refiner({
      media: ctx.capabilities.find(storageMediaCapability),
      interpolator: ctx.capabilities.find(videoInterpolatorCapability),
      publish: (key, state) => {
        if (state === undefined) ctx.state.remove(videoRefinementState, key);
        else ctx.state.set(videoRefinementState, key, state);
        showJob(key);
      },
      computing: (key, step) => {
        jobs.set(key, { ...step });
        showJob(key);
      },
      refresh: async (key) => {
        await ctx.services.call(routeRefreshService, { key });
      },
      warn: (message, error) => ctx.logger.warn({ error }, message),
    });
    ctx.services.provide(videoRefineService, ({ key, action }) => {
      if (action === 'start') refiner.start(key);
      else refiner.cancel(key);
      return {};
    });
    ctx.services.provide(jobCancelService, ({ key }) => {
      const job = ctx.state.get(jobState, key);
      if (job?.cancellable) refiner.cancel(key.slice(PREFIX.length));
      return {};
    });
    ctx.services.provide(jobDismissService, ({ key }) => {
      const job = ctx.state.get(jobState, key);
      if (job && jobIsOver(job)) {
        jobs.delete(key.slice(PREFIX.length));
        ctx.state.remove(jobState, key);
      }
      return {};
    });
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      riding = payload.state === 'running' || payload.state === 'paused';
      refiner.ride(riding);
      for (const key of jobs.keys()) showJob(key);
    });
    ctx.state.watch(routeOfferState, ({ entries }) => {
      offers = entries;
      refiner.offers(entries);
    });
    refiners.set(ctx, refiner);
  },

  stop(ctx) {
    refiners.get(ctx)?.dispose();
  },
});
