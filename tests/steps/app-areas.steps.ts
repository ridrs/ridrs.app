// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import {
  type Bicycle,
  equipmentBicycleChangedEvent,
  type LibraryWorkout,
  type PlannedWorkout,
  trainingCalendarState,
  trainingLibraryState,
} from '@ridrs/contracts';
import { createEvent, fireEvent, waitFor, within } from '@testing-library/dom';
import { type DragTransfer, dragTransfer } from '../support/drag-transfer.ts';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

/** The screen shown: the innermost one, as a screen in the content area sits in the main one. */
function shownScreen(world: RidrsWorld): HTMLElement {
  const screen = [...ui(world).querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

Then('the screen is marked as a preview', async function (this: RidrsWorld) {
  await waitFor(() => {
    const marker = shownScreen(this).querySelector('[data-preview]');
    assert.equal(marker?.textContent, 'Preview');
  });
});

/** The picture across the top of the shown screen: the first thing in its page. */
function heroOf(world: RidrsWorld): HTMLElement {
  const page = shownScreen(world).querySelector('.pv-page');
  const hero = [...(page?.children ?? [])].find((child) => child.tagName !== 'STYLE');
  assert.ok(hero?.matches('[data-hero]'), hero?.outerHTML.slice(0, 200) ?? 'empty page');
  return hero as HTMLElement;
}

Then(
  'the screen shows the picture {string} across the top',
  async function (this: RidrsWorld, path: string) {
    await waitFor(() => {
      const picture = heroOf(this).querySelector('img');
      assert.ok(
        picture?.getAttribute('src')?.endsWith(path),
        picture?.getAttribute('src') ?? 'no picture',
      );
    });
  },
);

Then(
  'the screen shows the heading {string} over the picture',
  async function (this: RidrsWorld, text: string) {
    await waitFor(() =>
      assert.equal(within(heroOf(this)).getByRole('heading', { level: 1 }).textContent, text),
    );
  },
);

Then("the picture's credits read {string}", async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.equal(heroOf(this).querySelector('[data-credits]')?.textContent, text),
  );
});

Then(
  'the top bar offers {string} in this order',
  async function (this: RidrsWorld, actionsCsv: string) {
    const actions = await within(ui(this)).findByTestId('slot-main-action');
    await waitFor(() => {
      assert.equal(actions.closest('[hidden]'), null, 'The global actions are hidden');
      assert.deepEqual(
        within(actions)
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label') ?? button.textContent),
        splitCsv(actionsCsv),
      );
    });
  },
);

Then('the screen shows the heading {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() => {
    const headings = within(shownScreen(this))
      .getAllByRole('heading', { level: 1 })
      .map((heading) => heading.textContent);
    assert.ok(headings.includes(text), `Headings: ${headings.join(', ')}`);
  });
});

Then('the button {string} is on', async function (this: RidrsWorld, name: string) {
  await waitFor(() =>
    assert.equal(
      within(ui(this)).getByRole('button', { name }).getAttribute('aria-pressed'),
      'true',
    ),
  );
});

Then('the button {string} is off', async function (this: RidrsWorld, name: string) {
  await waitFor(() =>
    assert.equal(
      within(ui(this)).getByRole('button', { name }).getAttribute('aria-pressed'),
      'false',
    ),
  );
});

Then('the user settings hold the file {string}', function (this: RidrsWorld, path: string) {
  assert.ok(this.settingsFiles.files.has(path), `Files: ${[...this.settingsFiles.files.keys()]}`);
});

function calendarDay(world: RidrsWorld, day: string): HTMLElement {
  const element = shownScreen(world).querySelector<HTMLElement>(`[data-calendar-day="${day}"]`);
  assert.ok(element, `No calendar day ${day}`);
  return element;
}

Then(
  'the calendar day {string} lists {string}',
  async function (this: RidrsWorld, day: string, entry: string) {
    await waitFor(() => assert.ok(calendarDay(this, day).textContent?.includes(entry)));
  },
);

Then(
  'the calendar day {string} shows {string} as done',
  async function (this: RidrsWorld, day: string, ride: string) {
    await waitFor(() =>
      assert.ok(
        [...calendarDay(this, day).querySelectorAll('li[data-done]')].some((li) =>
          li.textContent?.includes(ride),
        ),
      ),
    );
  },
);

Then(
  'the calendar day {string} shows {int} done ride(s)',
  async function (this: RidrsWorld, day: string, count: number) {
    await waitFor(() =>
      assert.equal(calendarDay(this, day).querySelectorAll('li[data-done]').length, count),
    );
  },
);

Then(
  'the calendar day {string} lists no {string}',
  async function (this: RidrsWorld, day: string, entry: string) {
    await waitFor(() => assert.ok(!calendarDay(this, day).textContent?.includes(entry)));
  },
);

Then(
  'the calendar day {string} shows {string} as done as planned',
  async function (this: RidrsWorld, day: string, name: string) {
    await waitFor(() =>
      assert.ok(
        [...calendarDay(this, day).querySelectorAll('li[data-done][data-as-planned]')].some((li) =>
          li.textContent?.includes(name),
        ),
        `No ride "${name}" done as planned on ${day}`,
      ),
    );
  },
);

Then(
  'the calendar day {string} lists {int} planned workout(s)',
  async function (this: RidrsWorld, day: string, count: number) {
    await waitFor(() =>
      assert.equal(
        calendarDay(this, day).querySelectorAll('li[data-state="planned"]').length,
        count,
      ),
    );
  },
);

Then(
  "the calendar's heading {string} links {string}",
  async function (this: RidrsWorld, title: string, link: string) {
    await waitFor(() => {
      const heading = within(shownScreen(this)).getByRole('heading', { name: new RegExp(title) });
      within(heading).getByRole('button', { name: link });
    });
    assert.equal(within(shownScreen(this)).getAllByRole('button', { name: link }).length, 1);
  },
);

/** A day of the large calendar, by its date. */
function calendarDate(world: RidrsWorld, date: string): HTMLElement {
  const element = shownScreen(world).querySelector<HTMLElement>(`[data-calendar-date="${date}"]`);
  assert.ok(element, `No calendar date ${date}`);
  return element;
}

Then(
  'the calendar date {string} lists {string}',
  async function (this: RidrsWorld, date: string, entry: string) {
    await waitFor(() => assert.ok(calendarDate(this, date).textContent?.includes(entry)));
  },
);

Then(
  'the calendar date {string} lists no {string}',
  async function (this: RidrsWorld, date: string, entry: string) {
    await waitFor(() => assert.ok(!calendarDate(this, date).textContent?.includes(entry)));
  },
);

Then(
  'the calendar date {string} shows {string} as done',
  async function (this: RidrsWorld, date: string, ride: string) {
    await waitFor(() =>
      assert.ok(
        [...calendarDate(this, date).querySelectorAll('li[data-done]')].some((li) =>
          li.textContent?.includes(ride),
        ),
        `No ride "${ride}" done on ${date}`,
      ),
    );
  },
);

Then('the calendar date {string} is shown', async function (this: RidrsWorld, date: string) {
  await waitFor(() => calendarDate(this, date));
});

Then(
  'the large calendar shows the month {string}',
  async function (this: RidrsWorld, month: string) {
    await waitFor(() =>
      assert.equal(
        shownScreen(this).querySelector('[data-month]')?.getAttribute('data-month'),
        month,
      ),
    );
  },
);

/** The `dataTransfer` of the drag on its way: every event of one drag gets the same. */
const transfers = new WeakMap<RidrsWorld, DragTransfer>();

type DragEventName = 'dragStart' | 'dragOver' | 'drop' | 'dragEnd';

/** Fires one event of the drag on its way at `element`, with the drag's data; `true` when it was taken. */
function fireDrag(world: RidrsWorld, name: DragEventName, element: HTMLElement): boolean {
  let transfer = transfers.get(world);
  if (!transfer || name === 'dragStart') {
    transfer = dragTransfer();
    transfers.set(world, transfer);
  }
  const event = createEvent[name](element);
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  return !fireEvent(element, event);
}

/** Drags `source` onto `target`, as the pointer does: start, over, drop where it was taken, end. */
async function dragOntoElement(
  world: RidrsWorld,
  source: HTMLElement,
  target: () => HTMLElement,
): Promise<void> {
  fireDrag(world, 'dragStart', source);
  await world.settle();
  const over = target();
  const taken = fireDrag(world, 'dragOver', over);
  await world.settle();
  // The web view drops only where the drag over was taken.
  if (taken) fireDrag(world, 'drop', over);
  fireDrag(world, 'dragEnd', source);
  await world.settle();
}

/** Drags `source` onto the calendar day `day`. */
const dragOnto = (world: RidrsWorld, source: HTMLElement, day: string): Promise<void> =>
  dragOntoElement(world, source, () => calendarDay(world, day));

/** The element to drag, once the screen has it. */
const draggable = (world: RidrsWorld, selector: string, name: string): Promise<HTMLElement> =>
  waitFor(() => {
    const element = [...shownScreen(world).querySelectorAll<HTMLElement>(selector)].find(
      (candidate) => candidate.textContent?.includes(name),
    );
    assert.ok(element, `Nothing to drag named "${name}"`);
    return element;
  });

When(
  'I drag the workout {string} onto {string}',
  async function (this: RidrsWorld, name: string, day: string) {
    await dragOnto(this, await draggable(this, 'article[draggable="true"]', name), day);
  },
);

When(
  'I drag the planned workout {string} onto {string}',
  async function (this: RidrsWorld, name: string, day: string) {
    await dragOnto(this, await draggable(this, 'li[draggable="true"]', name), day);
  },
);

/** The bin of the menu (ADR 0096), a drop target while something it takes is dragged. */
const bin = (world: RidrsWorld): HTMLElement => {
  const element = ui(world).querySelector<HTMLElement>('[data-recycle-bin]');
  assert.ok(element, 'The menu has no bin');
  return element;
};

/** The element a drag was started on, ended by `I end the drag`. */
const dragged = new WeakMap<RidrsWorld, HTMLElement>();

async function startDragging(world: RidrsWorld, source: HTMLElement): Promise<void> {
  dragged.set(world, source);
  fireDrag(world, 'dragStart', source);
  await world.settle();
}

When(
  'I start dragging the planned workout {string}',
  async function (this: RidrsWorld, name: string) {
    await startDragging(this, await draggable(this, 'li[draggable="true"]', name));
  },
);

When('I start dragging the workout {string}', async function (this: RidrsWorld, name: string) {
  await startDragging(this, await draggable(this, 'article[draggable="true"]', name));
});

When('I end the drag', async function (this: RidrsWorld) {
  const source = dragged.get(this);
  assert.ok(source, 'Nothing is being dragged');
  fireDrag(this, 'dragEnd', source);
  await this.settle();
});

/** Drags `source` into the bin of the menu. */
const dragIntoBin = (world: RidrsWorld, source: HTMLElement): Promise<void> =>
  dragOntoElement(world, source, () => bin(world));

/** A ride done, as the calendar lists it: draggable, but only into the bin. */
const RIDE = 'li[data-done][draggable="true"]';

When(
  'I drag the planned workout {string} into the bin',
  async function (this: RidrsWorld, name: string) {
    await dragIntoBin(this, await draggable(this, 'li[draggable="true"]', name));
  },
);

When('I start dragging the ride {string}', async function (this: RidrsWorld, name: string) {
  await startDragging(this, await draggable(this, RIDE, name));
});

When('I drag the ride {string} into the bin', async function (this: RidrsWorld, name: string) {
  await dragIntoBin(this, await draggable(this, RIDE, name));
});

/** A ride a provider cannot delete is listed, but not draggable: the bin would promise too much. */
Then('the ride {string} cannot be dragged', async function (this: RidrsWorld, name: string) {
  await waitFor(() => {
    const rides = [...shownScreen(this).querySelectorAll<HTMLElement>('li[data-done]')].filter(
      (ride) => ride.textContent?.includes(name),
    );
    assert.ok(rides.length > 0, `No ride "${name}" is listed`);
    for (const ride of rides) {
      assert.notEqual(ride.getAttribute('draggable'), 'true', `The ride "${name}" can be dragged`);
    }
  });
});

When(
  'I drag the ride {string} onto {string}',
  async function (this: RidrsWorld, name: string, day: string) {
    await dragOnto(this, await draggable(this, RIDE, name), day);
  },
);

Then('the bin in the menu takes it with {string}', async function (this: RidrsWorld, hint: string) {
  await waitFor(() => {
    const element = bin(this);
    assert.equal(element.dataset.armed, 'true', 'The bin takes nothing');
    assert.equal(element.querySelector('[data-bin-hint]')?.textContent?.trim(), hint);
  });
});

Then('the bin in the menu takes nothing', async function (this: RidrsWorld) {
  await waitFor(() => assert.equal(bin(this).dataset.armed, undefined, 'The bin takes a drag'));
});

/** The next ride (ADR 0096), a tile on the Ride page (ADR 0123). */
const nextRide = (world: RidrsWorld): HTMLElement => {
  const element = ui(world).querySelector<HTMLElement>('[data-next-ride]');
  assert.ok(element, 'There is no next ride');
  return element;
};

/** Drags `source` onto the next ride. */
const dragOntoNextRide = (world: RidrsWorld, source: HTMLElement): Promise<void> =>
  dragOntoElement(world, source, () => nextRide(world));

const plainText = (element: Element | null | undefined): string =>
  (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

When(
  'I drag the workout {string} onto the next ride',
  async function (this: RidrsWorld, name: string) {
    await dragOntoNextRide(this, await draggable(this, 'article[draggable="true"]', name));
  },
);

When(
  'I drag the route {string} onto the next ride',
  async function (this: RidrsWorld, title: string) {
    await dragOntoNextRide(this, await draggable(this, 'article[draggable="true"]', title));
  },
);

Then('the next ride is a tile on the Ride page', async function (this: RidrsWorld) {
  await waitFor(() => {
    const tile = ui(this).querySelector('[data-tile="ui-next-ride/next-ride"]');
    assert.ok(
      tile?.querySelector('[data-next-ride]'),
      'The Ride page has no tile of the next ride',
    );
  });
});

Then('the menu holds no next ride', async function (this: RidrsWorld) {
  await waitFor(() => assert.ok(ui(this).querySelector('[data-menu-item]'), 'No menu'));
  assert.equal(
    ui(this).querySelector('.mm-end [data-next-ride]'),
    null,
    'The menu holds the next ride',
  );
});

/** The declarations of the rules for `selector` in the style sheets within `root`. */
function rulesIn(root: Element | null, selector: string): string[] {
  const css = [...(root?.querySelectorAll('style') ?? [])]
    .map((s) => s.textContent ?? '')
    .join('\n');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`(?:^|[\\s},])${escaped}\\s*\\{([^}]*)\\}`, 'g'))].map(
    (m) => m[1] ?? '',
  );
}

const nextRideTile = (world: RidrsWorld) =>
  ui(world).querySelector('[data-tile="ui-next-ride/next-ride"]');

/** The arguments of every `linear-gradient(...)` in `value`, nested parentheses included. */
function linearGradients(value: string): string[] {
  const found: string[] = [];
  for (
    let at = value.indexOf('linear-gradient(');
    at >= 0;
    at = value.indexOf('linear-gradient(', at + 1)
  ) {
    let depth = 0;
    const start = at + 'linear-gradient('.length;
    for (let i = start; i < value.length; i++) {
      if (value[i] === '(') depth++;
      else if (value[i] === ')') {
        if (depth === 0) {
          found.push(value.slice(start, i));
          break;
        }
        depth--;
      }
    }
  }
  return found;
}

/** The colour stops' positions in a gradient's arguments, in order, as numbers of percent. */
function stopPositions(args: string): number[] {
  const flat = args.replace(/\([^()]*\)/g, '()');
  return flat
    .split(',')
    .slice(1)
    .flatMap((stop) => [...stop.matchAll(/(-?[\d.]+)%/g)].map((m) => Number(m[1])));
}

Then(
  'the picture behind the greeting is cut by two parallel diagonal bands',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const hero = ui(this).querySelector('[data-testid="main-hero"]');
      const backgrounds = rulesIn(hero, '.th-hero::before').flatMap((rule) =>
        [...rule.matchAll(/background(?:-image)?:([^;]*)/g)].map((m) => m[1] ?? ''),
      );
      // A band ends in a line: a gradient across the picture at a slant, with two stops at one place.
      const bands = backgrounds.flatMap(linearGradients).filter((args) => {
        const angle = /^\s*(-?[\d.]+)deg/.exec(args);
        if (!angle || Number(angle[1]) % 90 === 0) return false;
        const positions = stopPositions(args);
        return positions.some((p, i) => i > 0 && p === positions[i - 1]);
      });
      assert.ok(
        bands.length >= 2,
        `Expected two diagonal bands with sharp edges, found ${bands.length}`,
      );
      const angles = new Set(bands.map((args) => /^\s*(-?[\d.]+)deg/.exec(args)?.[1]));
      assert.equal(
        angles.size,
        1,
        `Expected the bands to run parallel, got the angles ${[...angles].join(', ')}`,
      );
    });
  },
);

Then(
  'the wide greeting is filled with the accent below the question',
  async function (this: RidrsWorld) {
    const title = await within(ui(this)).findByRole('heading', { level: 1 });
    const question = ui(this).querySelector('.tb-sub');
    assert.ok(question);
    const colour = getComputedStyle(title).color;
    assert.ok(colour && colour !== 'transparent' && colour !== 'rgba(0, 0, 0, 0)', colour);
    assert.equal(getComputedStyle(question).flexDirection, 'column');
  },
);

// happy-dom has no layout. Check the gradient stops here and their placement on a real display.
function wideBands(world: RidrsWorld) {
  const hero = ui(world).querySelector('[data-testid="main-hero"]');
  return rulesIn(hero, '[data-breakpoint="wide"] .th-hero::before')
    .flatMap(linearGradients)
    .filter((gradient) => /^\s*[\d.]+deg/.test(gradient));
}

Then(
  'both diagonal bands end within the first five columns on wide screens',
  function (this: RidrsWorld) {
    const ends = wideBands(this).map((band) => stopPositions(band).at(-1));
    assert.equal(ends.length, 2);
    for (const end of ends) assert.ok(end && end <= (5 / 12) * 100, `Band ends at ${end}%`);
  },
);

Then(
  'the next ride shades its text more than the greeting on wide screens',
  function (this: RidrsWorld) {
    const opacity = (gradient: string) => Number(/\/\s*([\d.]+)\)/.exec(gradient)?.[1]);
    const glass = rulesIn(nextRideTile(this), '[data-breakpoint="wide"] .nr').join('');
    const transmission = wideBands(this).reduce((light, band) => light * (1 - opacity(band)), 1);
    assert.ok(
      opacity(linearGradients(glass)[0] ?? '') > 1 - transmission,
      'The glass must be denser than both bands together',
    );
  },
);

Then(
  'the next ride extends past both bands without shifting its content',
  function (this: RidrsWorld) {
    const glass = rulesIn(nextRideTile(this), '[data-breakpoint="wide"] .nr').join('');
    const extension = Number(/margin-right:\s*-(\d+)%/.exec(glass)?.[1]);
    assert.ok(extension > 0, 'The glass must reach beyond the five-column tile');
    assert.ok(glass.includes(`padding-right: calc(28px + ${extension}%)`));
    const fade = stopPositions(linearGradients(glass)[0] ?? '').at(-2) ?? 0;
    assert.ok(fade * (1 + extension / 100) > 100, 'The fade starts beyond the tile');
  },
);

Then(
  'the wide picture softens below the bottom edge of the first row',
  async function (this: RidrsWorld) {
    const hero = ui(this).querySelector('[data-testid="main-hero"]');
    assert.ok(hero);
    const foot = rulesIn(hero, '[data-breakpoint="wide"] .th-hero::after').join('');
    assert.match(foot, /top: var\(--ms-hero-edge/);
    assert.match(foot, /backdrop-filter: blur\(/);
    const column = hero.closest<HTMLElement>('.ms-column');
    assert.ok(column);
    await waitFor(() => assert.match(column.style.getPropertyValue('--ms-hero-edge'), /px$/));
  },
);

Then(
  'the workout and the route of the next ride are no cards within it',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const tile = nextRideTile(this);
      assert.ok(
        tile?.querySelector('[data-next-ride-workout]'),
        'The next ride shows no workout part',
      );
      const rules = [
        ...rulesIn(tile, '.nr-part'),
        ...rulesIn(tile, '.nr-part:not([data-empty])'),
        ...rulesIn(tile, '.nr-part[data-empty]'),
      ];
      for (const rule of rules) {
        assert.doesNotMatch(
          rule,
          /(?:^|[\s;])(?:background|box-shadow|border(?!-(?:left|top)\b))[\w-]*:/,
          `A part is drawn as a card: ${rule}`,
        );
      }
    });
  },
);

Then('the next ride has no picture of its own', async function (this: RidrsWorld) {
  await waitFor(() => {
    const tile = nextRideTile(this);
    assert.ok(
      tile?.querySelector('[data-next-ride]'),
      'The Ride page has no tile of the next ride',
    );
    // A boolean, not the element: a failure must not print the whole headless DOM.
    assert.ok(tile?.querySelector('img') === null, 'The tile draws a picture');
    assert.doesNotMatch(rulesIn(tile, '.nr').join(';'), /url\(/);
  });
});

Then(
  'the glass and the edge of the next ride fade out before its right side',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const tile = nextRideTile(this);
      const pane = rulesIn(tile, '.nr').join(';');
      // The tile draws no edge of its own: it would not fade.
      assert.doesNotMatch(pane, /(?:^|[\s;])(?:border|box-shadow)\s*:/);
      const glass = linearGradients(/(?:^|[\s;])background:([^;]*)/.exec(pane)?.[1] ?? '');
      assert.ok(glass.length > 0, `The glass is no gradient: ${pane}`);
      for (const args of glass) assert.match(args, /^\s*90deg[^;]*,\s*transparent(?: \d+%)?\s*$/);
      const edge = rulesIn(tile, '.nr::after').join(';');
      assert.match(edge, /box-shadow:\s*inset 0 0 0 1px/);
      assert.match(
        edge,
        /(?:^|[\s;])mask-image:\s*linear-gradient\(\s*90deg\s*,\s*#000[^;]*,\s*transparent(?: \d+%)?\s*\)/,
      );
    });
  },
);

Then(
  'the top edge of the next ride runs further to the right than the rest of its edge',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const edge = rulesIn(nextRideTile(this), '.nr::after').join(';');
      const mask = /(?:^|[\s;])mask-image:([^;]*)/.exec(edge)?.[1] ?? '';
      // Where each layer of the mask is gone: the whole edge first, then the top line alone.
      const ends = linearGradients(mask).map((args) => stopPositions(args).at(-1) ?? 0);
      assert.equal(ends.length, 2, `Expected a mask for the edge and one for its top: ${mask}`);
      const [whole = 0, top = 0] = ends;
      assert.ok(top > whole, `The top edge ends at ${top} %, the rest at ${whole} %`);
      assert.match(edge, /mask-size:\s*100% 100%,\s*100% 1px\s*;/);
    });
  },
);

Then(
  'the next ride holds the {word} {string}',
  async function (this: RidrsWorld, slot: string, name: string) {
    await waitFor(() =>
      assert.equal(
        plainText(nextRide(this).querySelector(`[data-next-ride-${slot}] [data-next-ride-name]`)),
        name,
      ),
    );
  },
);

Then('the next ride holds no {word}', async function (this: RidrsWorld, slot: string) {
  await waitFor(() => {
    const zone = nextRide(this).querySelector(`[data-next-ride-${slot}]`);
    assert.ok(zone, `The next ride has no place for a ${slot}`);
    // A boolean, not the element: a failure must not print the whole headless DOM.
    assert.ok(zone.querySelector('[data-next-ride-name]') === null, `It holds ${zone.textContent}`);
  });
});

Then('the next ride reads {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.ok(plainText(nextRide(this)).includes(text), plainText(nextRide(this))),
  );
});

Then('the next ride says the workout is {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.equal(plainText(nextRide(this).querySelector('[data-next-ride-origin]')), text),
  );
});

Then(
  'the next ride offers the planned workout {string}',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() => {
      const offer = nextRide(this).querySelector('[data-next-ride-offer]');
      assert.ok(plainText(offer).includes(name), `Offered: "${plainText(offer)}"`);
      assert.ok(within(offer as HTMLElement).getByRole('button', { name: 'Take planned workout' }));
    });
  },
);

Then('the next ride offers no planned workout', async function (this: RidrsWorld) {
  await this.settle();
  await waitFor(() =>
    assert.equal(
      nextRide(this).querySelector('[data-next-ride-offer]'),
      null,
      'A planned workout is offered',
    ),
  );
});

When(
  'I drag the {word} of the next ride onto the bin',
  async function (this: RidrsWorld, slot: string) {
    const part = await waitFor(() => {
      const element = nextRide(this).querySelector<HTMLElement>(
        `[data-next-ride-${slot}][draggable="true"]`,
      );
      assert.ok(element, `The next ride has no ${slot} to drag`);
      return element;
    });
    await dragIntoBin(this, part);
  },
);

Then('the next ride cannot be started yet', async function (this: RidrsWorld) {
  await waitFor(() => {
    const start = within(nextRide(this)).getByRole('button', { name: 'Start next ride' });
    assert.ok((start as HTMLButtonElement).disabled, 'The next ride can be started');
  });
});

When('I press {string} in the details', async function (this: RidrsWorld, name: string) {
  const details = await within(ui(this)).findByTestId('workout-details');
  fireEvent.click(await within(details).findByRole('button', { name }));
  await this.settle();
});

Then('the Training area has no button {string}', function (this: RidrsWorld, name: string) {
  assert.equal(within(shownScreen(this)).queryByRole('button', { name }), null);
});

Then('the Training area has the button {string}', async function (this: RidrsWorld, name: string) {
  await waitFor(() => within(shownScreen(this)).getByRole('button', { name }));
});

Then('the large calendar is shown', async function (this: RidrsWorld) {
  await waitFor(() => assert.ok(shownScreen(this).querySelector('[data-testid="large-calendar"]')));
});

Then(
  'the calendar shows the week starting {string}',
  async function (this: RidrsWorld, date: string) {
    await waitFor(() =>
      assert.equal(
        shownScreen(this).querySelector('[data-week-start]')?.getAttribute('data-week-start'),
        date,
      ),
    );
  },
);

When(
  'I type {string} into {string}',
  async function (this: RidrsWorld, text: string, name: string) {
    const field = await within(ui(this)).findByRole('searchbox', { name });
    field.focus();
    fireEvent.change(field, { target: { value: text } });
    await this.settle();
  },
);

Then('the search finds {string}', async function (this: RidrsWorld, namesCsv: string) {
  const results = await within(ui(this)).findByTestId('search-results');
  await waitFor(() =>
    assert.deepEqual(
      within(results)
        .queryAllByRole('button')
        .filter((result) => result.matches('.tr-library-open, .pv-teaser-open'))
        .map((result) => result.getAttribute('aria-label')),
      splitCsv(namesCsv),
    ),
  );
});

Then(
  'the page shows the section {string} and no section {string}',
  async function (this: RidrsWorld, shown: string, absent: string) {
    await waitFor(() => {
      const headings = within(shownScreen(this))
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent);
      assert.ok(headings.includes(shown), `Sections: ${headings.join(', ')}`);
      assert.ok(!headings.includes(absent), `Sections: ${headings.join(', ')}`);
    });
  },
);

Then('the screen is not marked as a preview', async function (this: RidrsWorld) {
  await waitFor(() => assert.ok(shownScreen(this).childElementCount > 0));
  assert.equal(shownScreen(this).querySelector('[data-preview]'), null);
});

/** The garage's picture of the bicycle, beside its settings. */
function garagePicture(world: RidrsWorld): HTMLElement {
  const picture = shownScreen(world).querySelector<HTMLElement>('[data-bicycle-picture]');
  assert.ok(picture, 'The garage shows no picture of the bicycle');
  return picture;
}

Then(
  'the garage shows the picture {string} beside its settings',
  async function (this: RidrsWorld, path: string) {
    await waitFor(() => {
      const image = garagePicture(this).querySelector('img');
      assert.ok(
        image?.getAttribute('src')?.endsWith(path),
        image?.getAttribute('src') ?? 'no picture',
      );
      assert.equal(image?.getAttribute('alt'), '', 'The picture is decoration');
    });
  },
);

Then("the garage picture's credits read {string}", async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.equal(garagePicture(this).querySelector('[data-credits]')?.textContent, text),
  );
});

/** The lines below the drivetrain's heading in the garage's summary card, in their order. */
async function drivetrainLines(world: RidrsWorld, drivetrain: string, lines: readonly string[]) {
  await waitFor(() => {
    const heading = within(shownScreen(world)).getByRole('heading', { level: 3, name: drivetrain });
    const shown = [...(heading.parentElement?.querySelectorAll('p') ?? [])].map(
      (p) => p.textContent,
    );
    assert.deepEqual(shown, lines);
  });
}

Then(
  'the garage shows the drivetrain {string} with {string} and {string}',
  async function (this: RidrsWorld, drivetrain: string, first: string, second: string) {
    await drivetrainLines(this, drivetrain, [first, second]);
  },
);

Then(
  'the garage shows the drivetrain {string} with {string}, {string} and {string}',
  async function (
    this: RidrsWorld,
    drivetrain: string,
    chainrings: string,
    cassette: string,
    mode: string,
  ) {
    await drivetrainLines(this, drivetrain, [chainrings, cassette, mode]);
  },
);

Then(
  'the drivetrain editor is for the bicycle {string}',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() =>
      assert.equal(shownScreen(this).querySelector('[data-bicycle-name]')?.textContent, name),
    );
  },
);

Then('the garage shows the weight {string}', async function (this: RidrsWorld, weight: string) {
  await waitFor(() =>
    assert.equal(
      within(shownScreen(this)).getByRole('status', { name: 'Weight' }).textContent,
      weight,
    ),
  );
});

Then(
  'the latest bicycle handed to the next ride weighs {float} kg in {string} mode',
  async function (this: RidrsWorld, mass: number, mode: string) {
    await waitFor(() => {
      const bicycle = this.tapped
        .filter((e) => e.type === equipmentBicycleChangedEvent.id)
        .map((e) => e.payload as Bicycle)
        .at(-1);
      assert.ok(bicycle, 'Expected an "equipment.bicycle-changed" event');
      assert.equal(bicycle.mass, mass);
      const { shifting } = bicycle.drivetrain;
      assert.equal('mode' in shifting ? shifting.mode : undefined, mode);
    });
  },
);

/** The rider's workouts below the calendar: where a planned workout is dropped to keep it as one. */
const workoutsDrop = (world: RidrsWorld): Promise<HTMLElement> =>
  waitFor(() => {
    const element = shownScreen(world).querySelector<HTMLElement>('[data-workouts-drop]');
    assert.ok(element, 'The page shows no workouts to drop onto');
    return element;
  });

/** What the pointer showed over the workouts at the last drag: `none` when the drop was not taken. */
const dropEffects = new WeakMap<RidrsWorld, string>();

/** The handlers set the effect on the very object they are handed (the DOM here has no `DataTransfer`). */
const dataTransfers = new WeakMap<RidrsWorld, { dropEffect: string }>();

function withData(world: RidrsWorld, event: Event): Event {
  let dataTransfer = dataTransfers.get(world);
  if (!dataTransfer) {
    dataTransfer = { dropEffect: 'none' };
    dataTransfers.set(world, dataTransfer);
  }
  Object.defineProperty(event, 'dataTransfer', {
    value: Object.assign(dataTransfer, { effectAllowed: 'all', setData: () => undefined }),
  });
  return event;
}

/** Drags `source` over the workouts and keeps it there: what the pointer shows is kept for the checks. */
async function dragOverWorkouts(world: RidrsWorld, source: HTMLElement): Promise<boolean> {
  const target = await workoutsDrop(world);
  dataTransfers.delete(world);
  await startDragging(world, source);
  // A drag over that nothing takes leaves the default unprevented: the web view refuses the drop.
  const taken = !fireEvent(target, withData(world, createEvent.dragOver(target)));
  const effect = taken ? (dataTransfers.get(world)?.dropEffect ?? 'none') : 'none';
  dropEffects.set(world, effect);
  await world.settle();
  return effect !== 'none';
}

When(
  'I drag the planned workout {string} over the workouts',
  async function (this: RidrsWorld, name: string) {
    await dragOverWorkouts(this, await draggable(this, 'li[draggable="true"]', name));
  },
);

When(
  'I drag the workout {string} over the workouts',
  async function (this: RidrsWorld, name: string) {
    await dragOverWorkouts(this, await draggable(this, 'article[draggable="true"]', name));
  },
);

When(
  'I drag the planned workout {string} onto the workouts',
  async function (this: RidrsWorld, name: string) {
    const source = await draggable(this, 'li[draggable="true"]', name);
    const taken = await dragOverWorkouts(this, source);
    const target = await workoutsDrop(this);
    // The web view drops only where the drag over was taken.
    if (taken) fireEvent(target, withData(this, createEvent.drop(target)));
    fireEvent.dragEnd(source);
    await this.settle();
  },
);

Then('the workouts took the drop as a copy', function (this: RidrsWorld) {
  assert.equal(dropEffects.get(this), 'copy');
});

Then('the workouts refused the drop', function (this: RidrsWorld) {
  assert.equal(dropEffects.get(this), 'none');
});

Then(
  "the workouts to drop onto are the box of the workouts' tiles",
  async function (this: RidrsWorld) {
    const zone = await workoutsDrop(this);
    assert.ok(
      zone.matches('[data-testid="own-workouts"]'),
      'The drop area is not the box of the tiles',
    );
  },
);

Then('the workouts say {string}', async function (this: RidrsWorld, text: string) {
  const zone = await workoutsDrop(this);
  await waitFor(() =>
    assert.equal(zone.querySelector('[data-workouts-drop-hint]')?.textContent?.trim(), text),
  );
});

Then('the workouts say nothing about a drop', async function (this: RidrsWorld) {
  const zone = await workoutsDrop(this);
  await waitFor(() => assert.equal(zone.querySelector('[data-workouts-drop-hint]'), null));
});

/** The names on the tiles of the section "Workouts", the library of ridrs on this device. */
const ownWorkouts = (world: RidrsWorld): string[] =>
  [...shownScreen(world).querySelectorAll('[data-testid="own-workouts"] article h4')].map(
    (title) => title.textContent ?? '',
  );

Then(
  'the section "Workouts" shows the workout {string}',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() =>
      assert.ok(ownWorkouts(this).includes(name), `Workouts: ${ownWorkouts(this).join(', ')}`),
    );
  },
);

Then(
  'the section "Workouts" shows no workout {string}',
  async function (this: RidrsWorld, name: string) {
    await this.settle();
    assert.ok(!ownWorkouts(this).includes(name), `Workouts: ${ownWorkouts(this).join(', ')}`);
  },
);

Then(
  'the ridrs library holds {string} with the steps planned in intervals.icu',
  async function (this: RidrsWorld, name: string) {
    const host = this.ensureHost();
    const planned = (
      host.getState(trainingCalendarState.id).get('intervals.icu') as
        | { data?: { workouts: PlannedWorkout[] } }
        | undefined
    )?.data?.workouts.find((workout) => workout.name === name);
    assert.ok(planned && planned.steps.length > 0, `intervals.icu plans no "${name}" with steps`);
    await waitFor(() => {
      const source = host.getState(trainingLibraryState.id).get('ridrs') as
        | { data?: { workouts: LibraryWorkout[] } }
        | undefined;
      const saved = source?.data?.workouts.find((workout) => workout.name === name);
      assert.ok(saved, `The ridrs library has no workout "${name}"`);
      assert.notEqual(saved.id, planned.id);
      assert.deepEqual(saved.workout?.steps, planned.steps);
    });
  },
);

// ---- Choosing the drivetrain in the garage (brief 19) ----------------------------------------

/** The garage's set of toggles with this name: a `group` labelled by it. */
function garageGroup(world: RidrsWorld, name: string): HTMLElement {
  return within(shownScreen(world)).getByRole('group', { name });
}

/** A dropdown of the garage (the make), by its name; absent for a set of toggles. */
function garageDropdown(world: RidrsWorld, name: string): HTMLElement | null {
  return shownScreen(world).querySelector<HTMLElement>(`[data-dropdown="${name}"]`);
}

/** Opens the dropdown with this name if it is closed; true if it was opened here. */
async function openDropdown(world: RidrsWorld, name: string): Promise<boolean> {
  const dropdown = garageDropdown(world, name);
  if (!dropdown || dropdown.getAttribute('aria-expanded') === 'true') return false;
  fireEvent.click(dropdown);
  await world.settle();
  return true;
}

When(
  'I choose {string} as the {string} in the garage',
  async function (this: RidrsWorld, option: string, name: string) {
    await waitFor(() =>
      assert.ok(garageDropdown(this, name) ?? garageGroup(this, name), `No "${name}"`),
    );
    await openDropdown(this, name);
    const button = await waitFor(() =>
      within(garageGroup(this, name)).getByRole('button', { name: option }),
    );
    fireEvent.click(button);
    await this.settle();
  },
);

Then(
  'the garage offers {string} as the {string} with {string} on',
  async function (this: RidrsWorld, options: string, name: string, on: string) {
    await waitFor(() =>
      assert.ok(garageDropdown(this, name) ?? garageGroup(this, name), `No "${name}"`),
    );
    const opened = await openDropdown(this, name);
    await waitFor(() => {
      const buttons = within(garageGroup(this, name)).getAllByRole('button');
      assert.deepEqual(
        buttons.map((b) => b.textContent),
        splitCsv(options),
      );
      assert.deepEqual(
        buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
        [on],
      );
    });
    if (opened) {
      fireEvent.click(garageDropdown(this, name) as HTMLElement);
      await this.settle();
    }
  },
);

Then(
  'the garage offers no {string}, {string}, {string} or {string}',
  async function (this: RidrsWorld, a: string, b: string, c: string, d: string) {
    await waitFor(() => {
      for (const name of [a, b, c, d]) {
        assert.equal(within(shownScreen(this)).queryByRole('group', { name }), null, name);
      }
    });
  },
);

Then(
  'the garage shows the {string} {string} and the {string} {string}',
  async function (
    this: RidrsWorld,
    first: string,
    firstValue: string,
    second: string,
    secondValue: string,
  ) {
    await waitFor(() => {
      for (const [name, value] of [
        [first, firstValue],
        [second, secondValue],
      ] as const) {
        assert.equal(
          within(shownScreen(this)).getByRole('status', { name }).textContent,
          value,
          name,
        );
      }
    });
  },
);

Then('the garage offers no {string}', async function (this: RidrsWorld, name: string) {
  await waitFor(() => {
    assert.equal(within(shownScreen(this)).queryByRole('group', { name }), null, name);
    assert.equal(garageDropdown(this, name), null, name);
  });
});

Then(
  'the drivetrain editor shows no subtitle and no count of gears',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const head = shownScreen(this).querySelector('.ga-editor .pv-dialog-head');
      assert.ok(head, 'No drivetrain editor');
      assert.deepEqual(
        [...head.querySelectorAll('p')].map((p) => p.textContent),
        [shownScreen(this).querySelector('[data-bicycle-name]')?.textContent],
      );
      assert.equal(shownScreen(this).querySelector('[data-gears]'), null);
    });
  },
);

// ---- Gear suitability in the drivetrain editor (ADR 0138) -----------------------------------

/** The editor's indicators of gear suitability, by their headings. */
function suitabilityIndicators(world: RidrsWorld): readonly HTMLElement[] {
  const panel = shownScreen(world).querySelector<HTMLElement>('[data-suitability]');
  assert.ok(panel, 'The drivetrain editor shows no gear suitability');
  return [...panel.querySelectorAll<HTMLElement>('[data-indicator]')];
}

function suitabilityIndicator(world: RidrsWorld, title: string): HTMLElement {
  const found = suitabilityIndicators(world).find(
    (i) => i.querySelector('[data-heading]')?.textContent === title,
  );
  assert.ok(found, `No indicator "${title}"`);
  return found;
}

Then(
  'the gear suitability rates {string} in this order',
  async function (this: RidrsWorld, titles: string) {
    await waitFor(() =>
      assert.deepEqual(
        suitabilityIndicators(this).map((i) => i.querySelector('[data-heading]')?.textContent),
        splitCsv(titles),
      ),
    );
  },
);

Then(
  'the gear suitability shows {string} for {string}',
  async function (this: RidrsWorld, value: string, title: string) {
    await waitFor(() =>
      assert.equal(
        suitabilityIndicator(this, title).querySelector('[data-value]')?.textContent,
        value,
      ),
    );
  },
);

Then(
  'the gear suitability explains {string} for {string}',
  async function (this: RidrsWorld, text: string, title: string) {
    await waitFor(() =>
      assert.equal(suitabilityIndicator(this, title).getAttribute('title'), text),
    );
  },
);

Then(
  'the button {string} explains {string}',
  async function (this: RidrsWorld, name: string, text: string) {
    await waitFor(() =>
      assert.equal(
        within(shownScreen(this)).getByRole('button', { name }).getAttribute('title'),
        text,
      ),
    );
  },
);

Then(
  'the gear suitability shows its four scales without a heading, beside the settings',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const panel = shownScreen(this).querySelector('[data-suitability]');
      assert.ok(panel, 'No gear suitability');
      assert.equal(panel.querySelectorAll('[data-indicator]').length, 4);
      assert.equal(panel.querySelector('h1, h2, h3, h4'), null, 'A heading');
      assert.equal(panel.closest('.ga-settings'), null, 'Among the settings');
    });
  },
);

Then(
  'the search result {string} reads {string}',
  async function (this: RidrsWorld, name: string, text: string) {
    const results = await within(ui(this)).findByTestId('search-results');
    await waitFor(() =>
      assert.ok(within(results).getByRole('button', { name }).textContent?.includes(text)),
    );
  },
);

When('I open the search result {string}', async function (this: RidrsWorld, name: string) {
  const results = await within(ui(this)).findByTestId('search-results');
  fireEvent.click(await within(results).findByRole('button', { name }));
  await this.settle();
});

When(
  'I set the search slider {string} to {int}',
  async function (this: RidrsWorld, name: string, value: number) {
    const field = await within(ui(this)).findByRole('slider', { name });
    fireEvent.change(field, { target: { value: String(value) } });
    await this.settle();
  },
);

Then(
  'the search slider {string} reads {int}',
  async function (this: RidrsWorld, name: string, value: number) {
    const field = await within(ui(this)).findByRole('slider', { name });
    assert.equal((field as HTMLInputElement).value, String(value));
  },
);

Then('the plain search field reads {string}', async function (this: RidrsWorld, label: string) {
  const toolbar = await within(ui(this)).findByRole('form', { name: label });
  const field = within(toolbar).getByRole('searchbox', { name: 'Search' });
  assert.equal(field.getAttribute('placeholder'), label);
  assert.ok(
    !toolbar.querySelector('img, picture'),
    'The search bar must not repeat the hero image',
  );
});

Then('the search filter panel is {word}', async function (this: RidrsWorld, state: string) {
  const toggle = await within(ui(this)).findByRole('button', { name: 'Filters' });
  const open = state === 'open';
  await waitFor(() => {
    assert.equal(toggle.getAttribute('aria-expanded'), String(open));
    const panel = within(ui(this)).queryByRole('complementary', { name: 'Filters' });
    assert.equal(!!panel, open);
    if (panel) {
      assert.ok(panel.id && toggle.getAttribute('aria-controls') === panel.id);
      assert.ok(within(panel).getByRole('slider', { name: 'Duration from' }));
    }
  });
});

Then(
  'the search result {string} has a compact preview with easy and hard efforts',
  async function (this: RidrsWorld, name: string) {
    const results = await within(ui(this)).findByTestId('search-results');
    const card = await within(results).findByRole('button', { name });
    const chart = await within(card).findByTestId('workout-chart');
    assert.equal(chart.getAttribute('data-variant'), 'micro');
    const fills = Array.from(chart.querySelectorAll('path[data-fill]'), (p) =>
      p.getAttribute('fill'),
    );
    assert.ok(fills.includes('var(--wc-easy)'), String(fills));
    assert.ok(fills.includes('var(--wc-hard)'), String(fills));
  },
);
