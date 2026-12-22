// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { type DataTable, Given, Then, When } from '@cucumber/cucumber';
import {
  activityStartRequestedEvent,
  rideBriefingSetService,
  routeOfferState,
} from '@ridrs/contracts';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

const FIXTURES = resolve(import.meta.dirname, '../fixtures/plugins/briefing');

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

const briefing = (world: RidrsWorld) => within(ui(world)).getByTestId('briefing');
const plain = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

Given('the briefing fixture routes are installed', function (this: RidrsWorld) {
  this.extraPluginDirs.push(resolve(FIXTURES, 'routes'));
});

Given('the briefing fixture devices are installed', function (this: RidrsWorld) {
  this.extraPluginDirs.push(resolve(FIXTURES, 'devices'));
});

Then('the briefing asks for the {word}', async function (this: RidrsWorld, what: string) {
  await waitFor(() =>
    assert.ok(briefing(this).querySelector(`[data-picker="${what}"]`), `No ${what} to choose`),
  );
});

Then('the briefing does not ask for the {word}', async function (this: RidrsWorld, what: string) {
  await waitFor(() => {
    assert.ok(briefing(this));
    assert.equal(briefing(this).querySelector(`[data-picker="${what}"]`), null);
  });
});

Then(
  'the briefing shows the {word} {string}',
  async function (this: RidrsWorld, what: string, value: string) {
    await waitFor(() =>
      assert.equal(
        plain(within(briefing(this)).getByTestId(`briefing-${what}-chosen`).textContent),
        value,
      ),
    );
  },
);

Then('the briefing marks the {word} as fixed', async function (this: RidrsWorld, what: string) {
  await waitFor(() =>
    assert.equal(
      within(briefing(this)).getByTestId(`briefing-${what}-chosen`).dataset.fixed,
      'true',
    ),
  );
});

Then('the briefing says {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.ok(plain(briefing(this).textContent).includes(text), plain(briefing(this).textContent)),
  );
});

Then('the briefing shows the numbers:', async function (this: RidrsWorld, table: DataTable) {
  await waitFor(() => {
    const list = within(briefing(this)).getByTestId('briefing-summary');
    const pairs = [...list.querySelectorAll('dt')].map((t) => [
      plain(t.textContent),
      plain(t.nextElementSibling?.textContent),
    ]);
    assert.deepEqual(pairs, table.raw());
  });
});

Then('the briefing shows nothing below the summary', async function (this: RidrsWorld) {
  await waitFor(() => {
    const summary = within(briefing(this)).getByTestId('briefing-summary-section');
    assert.ok(summary.nextElementSibling === null, 'Something is below the summary');
  });
});

Then('the briefing is a dialog over an inert menu', async function (this: RidrsWorld) {
  await waitFor(() => {
    assert.ok(within(briefing(this)).getByRole('dialog', { name: 'Before you ride' }));
    assert.ok(within(ui(this)).getByTestId('main-header').hasAttribute('inert'));
  });
});

Then('the briefing footer contains only:', async function (this: RidrsWorld, table: DataTable) {
  await waitFor(() => {
    const footer = briefing(this).querySelector('footer');
    assert.ok(footer);
    assert.equal(plain(footer.textContent), table.raw()[0]?.join(''));
  });
});

Then('the briefing offers the download in the route panel', async function (this: RidrsWorld) {
  await waitFor(() => {
    const route = within(briefing(this)).getByTestId('briefing-route');
    assert.ok(within(route).getByRole('button', { name: 'Download route' }));
  });
});

Then(
  'the briefing draws the route profile above the workout chart',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const route = within(briefing(this)).getByTestId('briefing-route-profile');
      const chart = within(briefing(this)).getByTestId('briefing-workout-chart');
      assert.ok(route.querySelector('svg[role="img"]'), 'No route profile drawn');
      assert.ok(
        chart.querySelector('[role="img"], svg'),
        `No workout chart drawn: ${chart.parentElement?.outerHTML.slice(0, 600)}`,
      );
      assert.ok(
        route.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING,
        'The chart is not below',
      );
    });
  },
);

Then('the start button of the briefing is disabled', async function (this: RidrsWorld) {
  await waitFor(() =>
    assert.ok((within(briefing(this)).getByTestId('briefing-start') as HTMLButtonElement).disabled),
  );
});

const selection = (world: RidrsWorld) => [
  ...briefing(world).querySelectorAll<HTMLElement>('[data-picker] button'),
];

Then(
  'the {string} button of the briefing is disabled',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() =>
      assert.ok(
        (within(briefing(this)).getByRole('button', { name }) as HTMLButtonElement).disabled,
      ),
    );
  },
);

Then('the selection marks {string}', async function (this: RidrsWorld, name: string) {
  await waitFor(() =>
    assert.deepEqual(
      selection(this)
        .filter((item) => item.getAttribute('aria-pressed') === 'true')
        .map((item) => item.getAttribute('aria-label')),
      [name],
    ),
  );
});

Then('the selection offers {string}', async function (this: RidrsWorld, names: string) {
  await waitFor(() =>
    assert.equal(
      selection(this)
        .map((item) => item.getAttribute('aria-label'))
        .join(', '),
      names,
    ),
  );
});

When('I search the selection for {string}', async function (this: RidrsWorld, query: string) {
  fireEvent.input(within(briefing(this)).getByRole('searchbox'), { target: { value: query } });
  await this.settle();
});

When('I double-click {string} in the selection', async function (this: RidrsWorld, name: string) {
  const item = within(briefing(this)).getByRole('button', { name });
  fireEvent.click(item, { detail: 1 });
  fireEvent.click(item, { detail: 2 });
  fireEvent.doubleClick(item, { detail: 2 });
  await this.settle();
});

/** A double click whose first click brings another control under the pointer: it gets the rest. */
When(
  'I double-click {string} and the second click hits {string}',
  async function (this: RidrsWorld, first: string, second: string) {
    fireEvent.click(within(briefing(this)).getByRole('button', { name: first }), { detail: 1 });
    await this.settle();
    const brought = await within(briefing(this)).findByRole('button', { name: second });
    fireEvent.click(brought, { detail: 2 });
    fireEvent.doubleClick(brought, { detail: 2 });
    await this.settle();
  },
);

/** The ride requests the UI published. */
function requests(world: RidrsWorld) {
  return world.tapped
    .filter((e) => e.type === 'activity.start-requested')
    .map(
      (e) =>
        e.payload as {
          world?: { route?: string };
          workout?: {
            workout: { name: string; steps: unknown[] };
            planned?: { provider: string; id: string };
          };
        },
    );
}

Then('{int} ride(s) was/were requested', async function (this: RidrsWorld, count: number) {
  await waitFor(() => assert.equal(requests(this).length, count));
});

Then(
  'the latest ride request names the route {string}',
  async function (this: RidrsWorld, route: string) {
    await waitFor(() => assert.equal(requests(this).at(-1)?.world?.route, route));
  },
);

Then('the latest ride request names no route', async function (this: RidrsWorld) {
  await waitFor(() => {
    const latest = requests(this).at(-1);
    assert.ok(latest, 'No ride requested');
    assert.equal(latest.world, undefined);
  });
});

Then(
  'the latest ride request carries the workout {string}',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() => assert.equal(requests(this).at(-1)?.workout?.workout.name, name));
  },
);

Then('the latest ride request carries no workout', async function (this: RidrsWorld) {
  await waitFor(() => {
    const latest = requests(this).at(-1);
    assert.ok(latest, 'No ride requested');
    assert.equal(latest.workout, undefined);
  });
});

Then(
  'the latest ride request names the planned entry of {string}',
  async function (this: RidrsWorld, provider: string) {
    await waitFor(() => {
      const planned = requests(this).at(-1)?.workout?.planned;
      assert.equal(planned?.provider, provider);
      assert.ok(planned?.id);
    });
  },
);

Then('the latest ride request names no planned entry', async function (this: RidrsWorld) {
  await waitFor(() => assert.equal(requests(this).at(-1)?.workout?.planned, undefined));
});

Then(
  'the latest ride request has a step of {int} W',
  async function (this: RidrsWorld, watts: number) {
    await waitFor(() => {
      const text = JSON.stringify(requests(this).at(-1)?.workout?.workout.steps);
      assert.ok(text.includes(`"unit":"watts","start":{"low":${watts},"high":${watts}}`), text);
    });
  },
);

Then('the two ride requests ask for the same ride', async function (this: RidrsWorld) {
  await waitFor(() => {
    const [first, second] = requests(this);
    assert.ok(first && second);
    assert.deepEqual(second, first);
  });
});

const routeCard = (world: RidrsWorld, title: string) =>
  within(ui(world)).getByRole('button', { name: title }).closest('.pv-teaser') as HTMLElement;

Then(
  'the route card {string} has a profile of its own',
  async function (this: RidrsWorld, title: string) {
    await waitFor(() =>
      assert.ok(
        within(routeCard(this, title)).getByRole('img', { name: `Elevation profile of ${title}` }),
      ),
    );
  },
);

Then('the route card {string} has no profile', async function (this: RidrsWorld, title: string) {
  await waitFor(() => assert.equal(routeCard(this, title).querySelector('svg[role="img"]'), null));
});

/**
 * Every ride starts through the briefing (structured-workouts.md, section 11). The briefing still
 * offers a free ride and no workout where nothing fixed them.
 */
When('I start a free ride in the briefing', async function (this: RidrsWorld) {
  const shown = await within(ui(this)).findByTestId('briefing');
  for (const choice of ['Free ride', 'No workout']) {
    const option = within(shown).queryByRole('button', { name: choice });
    if (option) {
      fireEvent.click(option);
      await this.settle();
      fireEvent.click(within(shown).getByRole('button', { name: 'Confirm' }));
      await this.settle();
    }
  }
  fireEvent.click(await within(shown).findByRole('button', { name: 'Start Ride' }));
  await this.settle();
});

/**
 * A ride without a route and without a workout, for scenarios that need only a ride running. The
 * main screen has no button for it any more (ADR 0125): a free ride starts from a route. So the step
 * asks for the start as the UI would, through the UI bridge, and the briefing is left out.
 */
When('I start a free ride', async function (this: RidrsWorld) {
  const host = this.nativeApp?.host ?? this.ensureHost();
  host.publishEvent('ui-bridge', activityStartRequestedEvent, {});
  await this.settle();
});

/** The row of the selection by its name, and whether its picture has the AI label. */
async function pictureMarked(world: RidrsWorld, name: string): Promise<boolean> {
  const row = await waitFor(() => {
    const found = selection(world).find((item) => item.getAttribute('aria-label') === name);
    assert.ok(found, `The selection does not list "${name}"`);
    return found;
  });
  const seen = row.querySelector('[data-generated]') !== null;
  // Seen and read out alike.
  const read = row.getAttribute('aria-description')?.includes('AI picture') === true;
  assert.equal(seen, read, `"${name}" is marked for ${seen ? 'the eye' : 'the ear'} only`);
  return seen;
}

Then(
  'the briefing marks the picture of {string} as made by AI',
  async function (this: RidrsWorld, name: string) {
    assert.equal(await pictureMarked(this, name), true);
  },
);

Then(
  'the briefing does not mark the picture of {string} as made by AI',
  async function (this: RidrsWorld, name: string) {
    assert.equal(await pictureMarked(this, name), false);
  },
);

Then('the briefing explains {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.ok(
      [...briefing(this).querySelectorAll('[data-credits]')].some(
        (credit) => plain(credit.textContent) === text,
      ),
    ),
  );
});

When(
  'the selection picture of {string} fails to load',
  async function (this: RidrsWorld, name: string) {
    const item = within(briefing(this)).getByRole('button', { name });
    const image = item.querySelector('img');
    assert.ok(image);
    fireEvent.error(image);
    await this.settle();
  },
);

Then(
  'the selection shows the route icon for {string}',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() => {
      const item = within(briefing(this)).getByRole('button', { name });
      assert.ok(item.querySelector('[data-icon="route"]'));
      assert.ok(!item.querySelector('img'));
    });
  },
);

Given(
  'the briefing source offers {string} as a video with {string}',
  async function (this: RidrsWorld, title: string, landscape: string) {
    const ctx = this.ensureHost().getPluginContext('fixture-briefing-routes');
    assert.ok(ctx);
    const offer = [...ctx.state.entries(routeOfferState).values()].find((o) => o.title === title);
    assert.ok(offer);
    ctx.state.set(routeOfferState, offer.id, {
      ...offer,
      kind: 'video',
      world: { landscape, route: offer.id },
    });
    await this.flushState();
  },
);

const handoffs = new WeakMap<RidrsWorld, { count: number; release(): void }>();

Given(/^the next briefing handoff (fails|waits)$/, function (this: RidrsWorld, mode: string) {
  const host = this.ensureHost();
  const call = host.callService.bind(host);
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held = { count: 0, release };
  handoffs.set(this, held);
  host.callService = async (id, request, caller) => {
    if (id !== rideBriefingSetService.id || (request as { key: string }).key !== 'fixed') {
      return call(id, request, caller);
    }
    held.count += 1;
    if (mode === 'fails') {
      host.callService = call;
      throw new Error('Rejected briefing');
    }
    const result = await call(id, request, caller);
    await wait;
    return result;
  };
});

When('the briefing handoff completes', async function (this: RidrsWorld) {
  const held = handoffs.get(this);
  assert.ok(held);
  held.release();
  await this.settle();
  assert.equal(held.count, 1, 'Only one request should have been sent');
});

Then('the briefing handoff error is announced', async function (this: RidrsWorld) {
  const alert = await within(ui(this)).findByText('Could not open the briefing. Try again.');
  assert.equal(alert.getAttribute('role'), 'alert');
  assert.equal(ui(this).querySelector('[data-screen="briefing"]'), null);
});
