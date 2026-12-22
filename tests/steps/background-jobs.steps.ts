// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { Then } from '@cucumber/cucumber';
import type { Job, RouteOffer } from '@ridrs/contracts';
import { waitFor } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/* The background jobs of ADR 0114, as the app state `job` has them. */

const jobOf = (world: RidrsWorld, key: string) =>
  world.ensureHost().getState('job.entry').get(key) as Job | undefined;
const offerOf = (world: RidrsWorld, key: string) =>
  world.ensureHost().getState('route.offer').get(key) as RouteOffer | undefined;

async function waitForJob(
  world: RidrsWorld,
  key: string,
  holds: (job: Job) => boolean,
  what: string,
): Promise<void> {
  // The download and refinement use real disk I/O. Wait for the host's snapshot and
  // subsequent updates under the Cucumber step deadline, independent of CPU speed.
  await new Promise<void>((resolve) => {
    const watch = world
      .ensureHost()
      .watchState(`test: ${key} ${what}`, 'job.entry', ({ entries }) => {
        const job = entries.get(key) as Job | undefined;
        if (job && holds(job)) {
          watch.unsubscribe();
          resolve();
        }
      });
  });
}

Then('the job {string} is {string}', async function (this: RidrsWorld, key: string, json: string) {
  const expected = JSON.parse(json) as Record<string, unknown>;
  await waitForJob(
    this,
    key,
    (job) =>
      Object.entries(expected).every(([field, value]) =>
        isDeepStrictEqual(job[field as keyof Job], value),
      ),
    json,
  );
});

Then(
  'the job {string} is named after the route offer {string}',
  async function (this: RidrsWorld, key: string, offer: string) {
    const title = offerOf(this, offer)?.title;
    assert.ok(title, `Expected the route offer "${offer}"`);
    await waitForJob(this, key, (job) => job.name === title, `named "${title}"`);
  },
);

Then(
  'the job {string} has the progress of the download of {string}',
  async function (this: RidrsWorld, key: string, offer: string) {
    const shareOf = () => {
      const availability = offerOf(this, offer)?.availability;
      return availability?.state === 'fetching'
        ? availability.received / availability.size
        : undefined;
    };
    await this.waitForIo(() => (shareOf() ?? 0) > 0, `"${offer}" on its way`);
    const share = shareOf() as number;
    assert.ok(share < 1, `Expected the download halfway, not at ${share}`);
    await waitForJob(this, key, (job) => job.progress === share, `at ${share}`);
  },
);

Then(
  'the route {string} was downloaded in the quality {string} each of {int} times',
  function (this: RidrsWorld, key: string, quality: string, times: number) {
    const asked = this.serviceTraffic
      .filter((call) => call.service === 'route.fetch')
      .map((call) => call.request as { key: string; option?: string })
      .filter((request) => request.key === key);
    assert.deepEqual(
      asked.map((request) => request.option),
      Array.from({ length: times }, () => quality),
    );
  },
);

Then('there is no job {string}', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(() => jobOf(this, key) === undefined, `no job "${key}"`).catch(() =>
    assert.fail(`The job "${key}" is ${JSON.stringify(jobOf(this, key))}`),
  );
});

/* The list of ui-jobs. */

const shown = (world: RidrsWorld) => world.uiViews.at(-1)?.root as HTMLElement;

const listed = (world: RidrsWorld) =>
  new Map(
    [...shown(world).querySelectorAll<HTMLElement>('[data-jobs-page] [data-job]')].map((row) => [
      row.querySelector('[data-job-title]')?.textContent ?? '',
      row.querySelector('[data-job-status]')?.textContent ?? '',
    ]),
  );

Then('the menu has no entry {string}', async function (this: RidrsWorld, _label: string) {
  await this.settle();
  assert.equal(shown(this).querySelector('[data-jobs-entry]'), null);
});

Then(
  'the jobs entry in the menu counts {int} running job(s)',
  async function (this: RidrsWorld, count: number) {
    await waitFor(() => {
      const entry = shown(this).querySelector<HTMLElement>('[data-jobs-entry]');
      assert.ok(entry, 'The menu has no jobs entry');
      assert.equal(entry.dataset.count, String(count));
    });
  },
);

Then(
  'the jobs page lists {string} as {string}',
  async function (this: RidrsWorld, title: string, status: string) {
    await waitFor(() =>
      assert.equal(
        listed(this).get(title),
        status,
        `The page lists ${JSON.stringify([...listed(this)])}`,
      ),
    );
  },
);

Then('the jobs page does not list {string}', async function (this: RidrsWorld, title: string) {
  await waitFor(() => assert.ok(!listed(this).has(title), `The page lists ${title}`));
});

Then('the jobs page offers no {string} button', async function (this: RidrsWorld, label: string) {
  await waitFor(() => {
    const page = shown(this).querySelector<HTMLElement>('[data-jobs-page]');
    assert.ok(page, 'The jobs page is not shown');
    const names = [...page.querySelectorAll('button')].map((button) => button.textContent);
    assert.ok(!names.includes(label), `The page offers ${JSON.stringify(names)}`);
  });
});

Then('the global actions show no in-between frames', async function (this: RidrsWorld) {
  await this.settle();
  const actions = shown(this).querySelector('[data-testid="slot-main-action"]');
  assert.ok(actions, 'The main screen has no global actions');
  assert.doesNotMatch(actions.textContent ?? '', /in-between frames/i);
});
