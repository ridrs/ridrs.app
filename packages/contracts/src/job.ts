// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineState } from './app-state.ts';
import { defineService } from './services.ts';

/**
 * A piece of background work the rider can recognise (ADR 0114): a download, the refinement of a
 * route's video. Its key in `job.entry` is `<owner plugin id>:<its own id>`; the plugin that sets it
 * owns it, and `job.cancel` and `job.dismiss` reach that plugin.
 *
 * - `kind` says what sort of work it is, for the list's label and icon: `download`, `refine`.
 * - `name` names the thing it works on, as the rider knows it: the route's title.
 * - `progress`, 0 to 1, where the work can tell it; absent, it is shown going on without a share.
 * - `step` where the work goes in countable steps: the stretch `done` + 1 of `of`.
 * - `cancellable` whether `job.cancel` may stop it now.
 * - `pause`, where the rider can pause the job: `pausable` while they have not, `paused` once they
 *   have. A job whose `status` is `paused` for anything else, such as a ride, is `pausable` here.
 * - `reason` why it failed.
 * - `meta` what the owner and other plugins need to find the job again after a reload, such as
 *   the offer it is about (`offerId`). Visible to every plugin: never a secret.
 */
export const jobSchema = z
  .object({
    kind: z.string().min(1),
    name: z.string().min(1),
    status: z.enum(['queued', 'running', 'paused', 'done', 'failed', 'cancelled']),
    progress: z.number().min(0).max(1).optional(),
    step: z
      .object({ done: z.number().int().nonnegative(), of: z.number().int().positive() })
      .strict()
      .optional(),
    cancellable: z.boolean(),
    pause: z.enum(['pausable', 'paused']).optional(),
    reason: z.string().min(1).optional(),
    meta: z.record(z.string().min(1), z.union([z.string(), z.number()])),
  })
  .strict();

export type Job = z.infer<typeof jobSchema>;

/** Whether a job is over: it can be dismissed, not cancelled. */
export const jobIsOver = (job: Job): boolean =>
  job.status === 'done' || job.status === 'failed' || job.status === 'cancelled';

/** Every background job of every plugin, by its key (ADR 0114). */
export const jobState = defineState('job.entry', jobSchema);

const jobKeyRequest = z.object({ key: z.string().min(1) }).strict();

/** Stops a job whose `cancellable` is true; a job that is not answers with nothing done. */
export const jobCancelService = defineService('job.cancel', {
  request: jobKeyRequest,
  response: z.object({}).strict(),
  keyedBy: jobState,
});

/** Pauses a job until `job.resume`; for a job whose `pause` is not `pausable` it does nothing. */
export const jobPauseService = defineService('job.pause', {
  request: jobKeyRequest,
  response: z.object({}).strict(),
  keyedBy: jobState,
});

/** Goes on with a job the rider paused; for a job whose `pause` is not `paused` it does nothing. */
export const jobResumeService = defineService('job.resume', {
  request: jobKeyRequest,
  response: z.object({}).strict(),
  keyedBy: jobState,
});

/** Takes a job that is over out of the list. */
export const jobDismissService = defineService('job.dismiss', {
  request: jobKeyRequest,
  response: z.object({}).strict(),
  keyedBy: jobState,
});
