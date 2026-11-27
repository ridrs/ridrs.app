// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  definePlugin,
  type Job,
  jobCancelService,
  jobDismissService,
  jobIsOver,
  jobState,
  type RouteOffer,
  routeCancelService,
  routeOfferState,
} from '@ridrs/contracts';

const PREFIX = 'route-download-jobs:';

/**
 * The job of an offer's download, from what its offer says: running while it is `fetching`, then
 * done, cancelled or failed. `undefined` where the offer says nothing new about a job.
 */
function jobOf(offer: RouteOffer | undefined, before: Job | undefined): Job | undefined {
  const availability = offer?.availability;
  if (offer && availability?.state === 'fetching') {
    return {
      kind: 'download',
      name: offer.title,
      status: 'running',
      progress: availability.received / availability.size,
      cancellable: true,
      meta: { offerId: offer.id },
    };
  }
  // Only an offer whose download this plugin saw on its way ends a job: a route on the device
  // at the start is none.
  if (!before || jobIsOver(before)) return undefined;
  // A package is unpacked after its download: still the job, no longer cancellable.
  if (availability?.state === 'importing') {
    const { progress: _, ...rest } = before;
    return { ...rest, status: 'running', cancellable: false, ...(availability.progress === undefined ? {} : { progress: availability.progress }) };
  }
  const ended = { ...before, cancellable: false };
  if (availability?.state === 'ready') return { ...ended, status: 'done', progress: 1 };
  if (availability?.state === 'failed') return { ...ended, status: 'failed', reason: availability.reason };
  return { ...ended, status: 'cancelled' };
}

// Every download of a route is a background job (ADR 0114), whatever source or downloader does
// it: this plugin reads the offers' `fetching` and makes a job of each, and `job.cancel` cancels
// the download with `route.cancel`. A download that goes on after a reload (ADR 0112) is
// `fetching` again and so a job again.
export default definePlugin({
  start(ctx) {
    ctx.state.watch(routeOfferState, ({ entries, changed }) => {
      for (const id of changed) {
        const key = `${PREFIX}${id}`;
        const job = jobOf(entries.get(id), ctx.state.get(jobState, key));
        if (job) ctx.state.set(jobState, key, job);
      }
    });

    ctx.services.provide(jobCancelService, async ({ key }) => {
      const job = ctx.state.get(jobState, key);
      const offerId = job?.meta.offerId;
      if (job?.cancellable && typeof offerId === 'string') {
        await ctx.services.call(routeCancelService, { key: offerId });
      }
      return {};
    });

    ctx.services.provide(jobDismissService, ({ key }) => {
      const job = ctx.state.get(jobState, key);
      if (job && jobIsOver(job)) ctx.state.remove(jobState, key);
      return {};
    });
  },
});
