// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type Job,
  jobCancelService,
  jobDismissService,
  jobIsOver,
  jobPauseService,
  jobResumeService,
  jobState,
} from '@ridrs/contracts';
import { iconStyle, PREVIEW_CSS, reactComponent } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const ACTIVITY = new URL('./assets/icons/activity.svg', import.meta.url).href;

/** The list's page in the content area. */
const PAGE = 'jobs';

/** The count of running jobs at the top right of the round entry in the menu's footer (ADR 0120). */
const ENTRY_CSS = `
[data-jobs-entry] [data-jobs-count] { position: absolute; top: -4px; right: -6px; min-width: 20px; padding: 1px 6px;
  border-radius: var(--ridrs-radius-pill); background: var(--ridrs-accent, var(--ridrs-surface-raised));
  box-shadow: var(--ridrs-edge); color: var(--ridrs-accent-text, var(--ridrs-text));
  font: 500 var(--ridrs-size-label) var(--ridrs-font-mono); font-variant-numeric: tabular-nums; text-align: center; }
`;

const PAGE_CSS = `
.jb-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.jb-item { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 16px; border-radius: var(--ridrs-radius);
  background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge); }
.jb-text { display: flex; flex-direction: column; gap: 6px; flex: 1 1 260px; min-width: 0; }
.jb-text strong { overflow-wrap: anywhere; }
.jb-bar { height: 6px; border-radius: var(--ridrs-radius-pill); background: var(--ridrs-surface-raised); overflow: hidden; }
.jb-bar > span { display: block; height: 100%; background: var(--ridrs-text); transition: width .3s; }
.jb-bar[data-indeterminate] > span { width: 30%; animation: jb-slide 1.4s ease-in-out infinite; }
@keyframes jb-slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
@media (prefers-reduced-motion: reduce) { .jb-bar[data-indeterminate] > span { animation: none; width: 100%; opacity: .4; } }
.jb-failed { color: var(--ridrs-danger); }
`;

/** Running first, then what waits, then what is over; within each, in the order they came. */
const RANK: Readonly<Record<Job['status'], number>> = {
  running: 0,
  paused: 1,
  queued: 2,
  failed: 3,
  cancelled: 4,
  done: 5,
};

const isRunning = (job: Job) => !jobIsOver(job);

const titleOf = (text: Messages, job: Job) => `${text.kinds[job.kind] ?? job.kind}: ${job.name}`;

/** One line of what the job does now: its status, its step and its share. */
function statusOf(text: Messages, job: Job): string {
  switch (job.status) {
    case 'queued':
      return text.queued;
    case 'paused':
      return job.pause === 'paused' ? text.paused : text.pausedForRide;
    case 'done':
      return text.done;
    case 'cancelled':
      return text.cancelled;
    case 'failed':
      return text.failed(job.reason);
    case 'running':
      return [
        job.step ? text.step(job.step.done + 1, job.step.of) : undefined,
        job.progress === undefined ? undefined : text.percent(job.progress),
      ]
        .filter((part) => part !== undefined)
        .join(' · ');
  }
}

function useJobs(ctx: UiContext): readonly (readonly [string, Job])[] {
  const entries = useStateEntries(ctx, jobState);
  return [...entries.entries()]
    .filter((entry): entry is [string, Job] => entry[1] !== undefined)
    .map((entry, order) => ({ entry, order }))
    .sort((a, b) => RANK[a.entry[1].status] - RANK[b.entry[1].status] || a.order - b.order)
    .map(({ entry }) => entry);
}

/**
 * The menu's entry to the list (ADR 0114), with the number of jobs that run or wait. Only there
 * while there is a job, so the menu stays as it was when nothing runs.
 */
function JobsEntryView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const jobs = useJobs(ctx);
  const running = jobs.filter(([, job]) => isRunning(job)).length;
  const [page, setPage] = useState<string>();
  useEffect(() => ctx.onNavigated((_, shownPage) => setPage(shownPage)), [ctx]);
  if (jobs.length === 0 && page !== PAGE) return null;
  return (
    <button
      type="button"
      data-menu-item
      data-jobs-entry
      data-count={running}
      aria-current={page === PAGE ? 'page' : undefined}
      aria-description={running > 0 ? text.running(running) : undefined}
      onClick={() => ctx.navigate(PAGE)}
    >
      <style>{ENTRY_CSS}</style>
      <span data-menu-icon aria-hidden="true" style={iconStyle(ACTIVITY)} />
      <span data-menu-label>{text.jobs}</span>
      {running > 0 ? (
        <span data-jobs-count aria-hidden="true">
          {running}
        </span>
      ) : null}
    </button>
  );
}

export const JobsEntry = reactComponent((ctx) => <JobsEntryView ctx={ctx} />);

/**
 * Every job of every plugin, as its owner says it (ADR 0114): the list knows no download and no
 * refinement, only kinds, names, statuses and shares. A job its owner lets the rider
 * pause has Pause, then Resume.
 */
function JobsPageView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const jobs = useJobs(ctx);
  const call = (
    service: typeof jobCancelService | typeof jobDismissService | typeof jobPauseService | typeof jobResumeService,
    key: string,
  ) => {
    ctx.call(service, { key }).catch((error: unknown) => ctx.logger.warn(`Could not ${service.id} "${key}": ${String(error)}`));
  };

  return (
    <div className="pv-page" data-jobs-page>
      <style>{PREVIEW_CSS}</style>
      <style>{PAGE_CSS}</style>
      <header className="pv-title">
        <h1>{text.jobs}</h1>
      </header>
      <p className="pv-muted">{text.intro}</p>
      {jobs.length === 0 ? (
        <section className="pv-section" data-jobs-empty>
          <p>{text.empty}</p>
        </section>
      ) : (
        <ul className="jb-list">
          {jobs.map(([key, job]) => {
            const title = titleOf(text, job);
            return (
              <li key={key} className="jb-item" data-job={key} data-status={job.status}>
                <div className="jb-text">
                  <strong data-job-title>{title}</strong>
                  {job.status === 'running' ? (
                    <div
                      className="jb-bar"
                      role="progressbar"
                      aria-label={title}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={job.progress === undefined ? undefined : Math.round(job.progress * 100)}
                      data-indeterminate={job.progress === undefined || undefined}
                    >
                      <span style={job.progress === undefined ? undefined : { width: `${job.progress * 100}%` }} />
                    </div>
                  ) : null}
                  <span className={job.status === 'failed' ? 'jb-failed' : 'pv-muted'} data-job-status>
                    {statusOf(text, job)}
                  </span>
                </div>
                {job.pause && !jobIsOver(job) ? (
                  <button
                    type="button"
                    className="pv-button"
                    aria-label={job.pause === 'paused' ? text.resume(title) : text.pause(title)}
                    onClick={() => call(job.pause === 'paused' ? jobResumeService : jobPauseService, key)}
                  >
                    {job.pause === 'paused' ? text.resumeLabel : text.pauseLabel}
                  </button>
                ) : null}
                {job.cancellable ? (
                  <button
                    type="button"
                    className="pv-button"
                    aria-label={text.cancel(title)}
                    onClick={() => call(jobCancelService, key)}
                  >
                    {text.cancelLabel}
                  </button>
                ) : jobIsOver(job) ? (
                  <button
                    type="button"
                    className="pv-button"
                    aria-label={text.remove(title)}
                    onClick={() => call(jobDismissService, key)}
                  >
                    {text.removeLabel}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const JobsPage = reactComponent((ctx) => <JobsPageView ctx={ctx} />);
