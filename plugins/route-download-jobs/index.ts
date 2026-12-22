// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  type Job,
  jobCancelService,
  jobDismissService,
  jobIsOver,
  jobPauseService,
  jobResumeService,
  jobState,
  type RouteOffer,
  routeCancelService,
  routeFetchService,
  routeOfferState,
} from '@ridrs/contracts';

const PREFIX = 'route-download-jobs:';

/**
 * The job of an offer's download, from what its offer says: running while it is `fetching`, then
 * done, cancelled or failed; paused where it stopped because the rider paused it (`pausing`, then
 * the job itself). `undefined` where the offer says nothing new about a job.
 */
function jobOf(
  offer: RouteOffer | undefined,
  before: Job | undefined,
  pausing: boolean,
): Job | undefined {
  const availability = offer?.availability;
  if (offer?.stream) {
    const { saving, saveFailed } = offer.stream;
    if (saving !== undefined) {
      return {
        kind: 'download',
        name: offer.title,
        status: 'running',
        progress: saving,
        cancellable: true,
        meta: { offerId: offer.id },
      };
    }
    // Only the explicit offline copy is a job. Stream attempts leave download history alone.
    if (before?.status !== 'running') return undefined;
    return saveFailed
      ? { ...before, status: 'failed', cancellable: false, reason: saveFailed }
      : { ...before, status: 'cancelled', cancellable: false };
  }
  if (offer && availability?.state === 'fetching') {
    return {
      kind: 'download',
      name: offer.title,
      status: 'running',
      progress: availability.received / availability.size,
      cancellable: true,
      // Only a download whose quality is known can go on in the same one.
      ...(offer.download ? { pause: 'pausable' as const } : {}),
      meta: { offerId: offer.id },
    };
  }
  // Only an offer whose download this plugin saw on its way ends a job: a route on the device
  // at the start is none.
  if (!before || jobIsOver(before)) return undefined;
  // A package is unpacked after its download: still the job, no longer cancellable.
  if (availability?.state === 'importing') {
    const { progress: _, pause: __, ...rest } = before;
    return {
      ...rest,
      status: 'running',
      cancellable: false,
      ...(availability.progress === undefined ? {} : { progress: availability.progress }),
    };
  }
  if (availability?.state === 'fetchable' && (pausing || before.pause === 'paused')) {
    return { ...before, status: 'paused', pause: 'paused', cancellable: true };
  }
  const { pause: _, ...rest } = before;
  const ended = { ...rest, cancellable: false };
  if (availability?.state === 'ready') return { ...ended, status: 'done', progress: 1 };
  if (availability?.state === 'failed')
    return { ...ended, status: 'failed', reason: availability.reason };
  return { ...ended, status: 'cancelled' };
}

// Every download of a route is a background job (ADR 0114), whatever source or downloader does
// it: this plugin reads the offers' `fetching` and makes a job of each, and `job.cancel` cancels
// the download with `route.cancel`. So does `job.pause`, which keeps the job: what was fetched
// stays, and `job.resume` goes on from it with `route.fetch` in the same quality. A download that goes on after a reload (ADR 0112) is
// `fetching` again and so a job again.
export default definePlugin({
  start(ctx) {
    /** The jobs the rider paused whose download has not stopped yet. */
    const pausing = new Set<string>();
    ctx.state.watch(routeOfferState, ({ entries, changed }) => {
      for (const id of changed) {
        const key = `${PREFIX}${id}`;
        const offer = entries.get(id);
        const job = jobOf(offer, ctx.state.get(jobState, key), pausing.has(key));
        if (offer?.availability.state !== 'fetching') pausing.delete(key);
        if (job) ctx.state.set(jobState, key, job);
      }
    });

    ctx.services.provide(jobCancelService, async ({ key }) => {
      const job = ctx.state.get(jobState, key);
      const offerId = job?.meta.offerId;
      if (!job?.cancellable || typeof offerId !== 'string') return {};
      pausing.delete(key);
      if (job.pause === 'paused') {
        // Its download stopped when it was paused: only the job is left to cancel.
        const { pause: _, ...rest } = job;
        ctx.state.set(jobState, key, { ...rest, status: 'cancelled', cancellable: false });
      } else {
        await ctx.services.call(routeCancelService, { key: offerId });
      }
      return {};
    });

    ctx.services.provide(jobPauseService, async ({ key }) => {
      const job = ctx.state.get(jobState, key);
      const offerId = job?.meta.offerId;
      if (job?.pause !== 'pausable' || typeof offerId !== 'string') return {};
      pausing.add(key);
      try {
        await ctx.services.call(routeCancelService, { key: offerId });
      } catch (error) {
        pausing.delete(key);
        throw error;
      }
      return {};
    });

    ctx.services.provide(jobResumeService, async ({ key }) => {
      const job = ctx.state.get(jobState, key);
      const offerId = job?.meta.offerId;
      if (job?.pause !== 'paused' || typeof offerId !== 'string') return {};
      const option = ctx.state.get(routeOfferState, offerId)?.download?.option;
      await ctx.services.call(routeFetchService, {
        key: offerId,
        ...(option === undefined ? {} : { option }),
      });
      return {};
    });

    ctx.services.provide(jobDismissService, ({ key }) => {
      const job = ctx.state.get(jobState, key);
      if (job && jobIsOver(job)) ctx.state.remove(jobState, key);
      return {};
    });
  },
});
