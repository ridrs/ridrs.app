// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { type DataTable, Then } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

const plain = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The live value of one metric of the ride menu's summary strip. */
const summaryValue = (world: RidrsWorld, metric: string): string => {
  const item = within(ui(world))
    .getByTestId('ride-menu-summary')
    .querySelector(`[data-metric="${metric}"] [data-value]`);
  assert.ok(item, `No "${metric}" in the ride menu's summary`);
  return plain(item.textContent);
};

/** Settles the host while the values are not there yet: the summary follows the ride a tick later. */
async function eventually(world: RidrsWorld, check: () => void): Promise<void> {
  await world.settle();
  await waitFor(check);
}

Then('the ride menu shows the time {string}', async function (this: RidrsWorld, time: string) {
  await eventually(this, () => assert.equal(summaryValue(this, 'time'), time));
});

Then(
  'the ride menu shows the power {string} and the heart rate {string}',
  async function (this: RidrsWorld, power: string, heartRate: string) {
    await eventually(this, () => {
      assert.equal(summaryValue(this, 'power'), power);
      assert.equal(summaryValue(this, 'heart-rate'), heartRate);
    });
  },
);

for (const [words, kind] of [
  ['power distribution', 'power'],
  ['heart rate distribution', 'heart-rate'],
] as const) {
  const panel = (world: RidrsWorld) => within(ui(world)).getByTestId(`distribution-${kind}`);
  /** The bars that hold time, as "range of zone". */
  const barsWithTime = (world: RidrsWorld) =>
    [...panel(world).querySelectorAll<SVGElement>('[data-bar]')]
      .filter((bar) => Number(bar.dataset.seconds) > 0)
      .map((bar) => `${bar.dataset.range} of ${bar.dataset.zone}`);

  Then(
    `the ${words} shows the zone bands {string}`,
    async function (this: RidrsWorld, list: string) {
      await eventually(this, () => {
        const bands = [...panel(this).querySelectorAll<SVGElement>('[data-band]')].map(
          (band) => band.dataset.band,
        );
        assert.deepEqual(bands, list.split(', '));
      });
    },
  );

  Then(
    `the ${words}'s band {string} spans {int} to {int}`,
    async function (this: RidrsWorld, zone: string, from: number, to: number) {
      await eventually(this, () => {
        const band = panel(this).querySelector<SVGElement>(`[data-band="${zone}"]`);
        assert.ok(band, `No band ${zone}`);
        assert.deepEqual([Number(band.dataset.from), Number(band.dataset.to)], [from, to]);
      });
    },
  );

  Then(
    `the ${words} shows the maximum {string} and the average {string}`,
    async function (this: RidrsWorld, maximum: string, average: string) {
      await eventually(this, () => {
        const figure = (name: string) =>
          plain(panel(this).querySelector(`[data-figure="${name}"] [data-value]`)?.textContent);
        assert.deepEqual([figure('max'), figure('avg')], [maximum, average]);
      });
    },
  );

  Then(
    `the ${words} has all its time in the bar {string} of {string}`,
    async function (this: RidrsWorld, range: string, zone: string) {
      await eventually(this, () => assert.deepEqual(barsWithTime(this), [`${range} of ${zone}`]));
    },
  );

  Then(
    `the ${words} has time in the bars {string} of {string} and {string} of {string}`,
    async function (
      this: RidrsWorld,
      first: string,
      firstZone: string,
      second: string,
      secondZone: string,
    ) {
      await eventually(this, () => {
        const bars = barsWithTime(this);
        assert.ok(bars.includes(`${first} of ${firstZone}`), bars.join(', '));
        assert.ok(bars.includes(`${second} of ${secondZone}`), bars.join(', '));
      });
    },
  );

  Then(`the ${words} says {string}`, async function (this: RidrsWorld, message: string) {
    await eventually(this, () => {
      assert.ok(plain(panel(this).textContent).includes(message), plain(panel(this).textContent));
      assert.equal(panel(this).querySelectorAll('[data-bar]').length, 0, 'Expected no bars');
    });
  });
}

Then('the ride stats show:', async function (this: RidrsWorld, table: DataTable) {
  await eventually(this, () => {
    const stats = within(ui(this)).getByTestId('ride-stats');
    const shown = new Map(
      [...stats.querySelectorAll('[data-stat]')].map((row) => [
        plain(row.querySelector('dt')?.textContent),
        plain(row.querySelector('dd')?.textContent),
      ]),
    );
    for (const { stat, value } of table.hashes() as { stat: string; value: string }[]) {
      assert.equal(shown.get(stat), value, `${stat} in ${JSON.stringify([...shown])}`);
    }
  });
});

const drawnSeries = (world: RidrsWorld): string[] =>
  [
    ...within(ui(world))
      .getByTestId('ride-performance')
      .querySelectorAll<SVGElement>('[data-series]'),
  ]
    .filter((line) => (line.getAttribute('d') ?? '').includes('L'))
    .map((line) => line.dataset.series ?? '');

Then(
  /^the ride performance chart draws ((?:"[^"]+"(?:, | and )?)+)$/,
  async function (this: RidrsWorld, list: string) {
    const expected = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');
    await eventually(this, () => {
      const drawn = drawnSeries(this);
      for (const series of expected)
        assert.ok(drawn.includes(series), `${series} in ${drawn.join(', ')}`);
    });
  },
);

Then(
  'the ride performance chart draws no {string}',
  async function (this: RidrsWorld, series: string) {
    await eventually(this, () => assert.equal(drawnSeries(this).includes(series), false));
  },
);
