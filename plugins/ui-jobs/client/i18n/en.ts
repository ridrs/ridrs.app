// SPDX-License-Identifier: AGPL-3.0-or-later

/** The job list's texts in English (ADR 0072): the shape of every language. */
export const en = {
  jobs: 'Jobs',
  running: (count: number) => (count === 1 ? '1 job running' : `${count} jobs running`),
  intro: 'What the app does in the background: downloads, the in-between frames of downloaded videos and moving media to another place.',
  empty: 'Nothing runs in the background.',
  /** The kind of a job, before its name; a kind not listed is shown as it is. */
  kinds: { download: 'Download', refine: 'In-between frames', 'move-media': 'Move videos and music' } as Readonly<Record<string, string>>,
  queued: 'Waiting',
  paused: 'Paused while you ride',
  done: 'Done',
  cancelled: 'Cancelled',
  failed: (reason: string | undefined) => (reason ? `Failed: ${reason}` : 'Failed'),
  step: (number: number, of: number) => `Stretch ${number} of ${of}`,
  percent: (share: number) => `${Math.round(share * 100)} %`,
  cancelLabel: 'Cancel',
  cancel: (title: string) => `Cancel ${title}`,
  removeLabel: 'Remove',
  remove: (title: string) => `Remove ${title}`,
};

export type Messages = typeof en;
