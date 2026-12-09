// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { type ActivityState, activityStateChangedEvent } from '@ridrs/contracts';
import { screenshotPath } from '@ridrs/recording';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { simulatedIntervalsIcu } from './training.steps.ts';

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

const plain = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

async function debriefing(world: RidrsWorld): Promise<HTMLElement> {
  await world.settle();
  return await waitFor(() => {
    const screen = ui(world).querySelector<HTMLElement>('[data-testid="debriefing"]');
    assert.ok(screen, 'No debriefing shown');
    return screen;
  });
}

Then(
  'the debriefing footer has {string} at the start and {string} at the end',
  async function (this: RidrsWorld, startLabel: string, endLabel: string) {
    const screen = await debriefing(this);
    await waitFor(() => {
      const footer = screen.querySelector<HTMLElement>('footer.pv-dialog-foot');
      assert.ok(footer, 'Expected a .pv-dialog-foot footer in the debriefing');
      const end = footer.querySelector<HTMLElement>('.pv-dialog-foot-end');
      assert.ok(end, 'Expected .pv-dialog-foot-end in the debriefing footer');
      const startBtn = [...footer.querySelectorAll<HTMLButtonElement>(':scope > button')].find(
        (b) => plain(b.textContent) === startLabel,
      );
      const endBtn = [...end.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => plain(b.textContent) === endLabel,
      );
      assert.ok(startBtn, `Expected "${startLabel}" at the start of DialogFooter`);
      assert.ok(endBtn, `Expected "${endLabel}" at the end of DialogFooter`);
    });
  },
);

Then(
  'the debriefing footer has no text beside {string}',
  async function (this: RidrsWorld, endLabel: string) {
    const screen = await debriefing(this);
    await waitFor(() => {
      const end = screen.querySelector<HTMLElement>('footer.pv-dialog-foot .pv-dialog-foot-end');
      assert.ok(end, 'Expected .pv-dialog-foot-end in the debriefing footer');
      assert.equal(plain(end.textContent), endLabel);
    });
  },
);

Then('the debriefing ride title is {string}', async function (this: RidrsWorld, expected: string) {
  const screen = await debriefing(this);
  await waitFor(() => {
    const input = within(screen).getByRole<HTMLInputElement>('textbox', { name: /ride title/i });
    assert.equal(input.value, expected);
  });
});

When(
  'I change the debriefing ride title to {string}',
  async function (this: RidrsWorld, nextTitle: string) {
    const screen = await debriefing(this);
    const input = await waitFor(() =>
      within(screen).getByRole<HTMLInputElement>('textbox', { name: /ride title/i }),
    );
    fireEvent.change(input, { target: { value: nextTitle } });
    await this.settle();
  },
);

Then(
  'intervals.icu received the ride named {string}',
  async function (this: RidrsWorld, expectedName: string) {
    const sim = simulatedIntervalsIcu(this);
    await this.waitForIo(() => sim.uploads.length > 0, 'an upload to intervals.icu');
    const latest = sim.uploads.at(-1) as { name?: string | null } | undefined;
    assert.equal(latest?.name, expectedName);
  },
);

Then(
  'the debriefing upload switch for {string} is {word}',
  async function (this: RidrsWorld, serviceLabel: string, stateWord: string) {
    const screen = await debriefing(this);
    const expected = stateWord === 'on' ? 'true' : 'false';
    await waitFor(() => {
      const toggle = within(screen).getByRole('switch', {
        name: new RegExp(`upload.*${serviceLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'),
      });
      assert.equal(toggle.getAttribute('aria-checked'), expected);
    });
  },
);

When(
  'I toggle the debriefing upload switch for {string}',
  async function (this: RidrsWorld, serviceLabel: string) {
    const screen = await debriefing(this);
    const toggle = await waitFor(() =>
      within(screen).getByRole('switch', {
        name: new RegExp(`upload.*${serviceLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'),
      }),
    );
    fireEvent.click(toggle);
    await this.settle();
  },
);

When(
  '{int} screenshots exist for the current ride',
  async function (this: RidrsWorld, count: number) {
    assert.ok(this.memoryFiles, 'Expected MemoryAppFiles');
    const started = this.hostObserved
      .filter((e) => e.type === activityStateChangedEvent.id)
      .map((e) => e.payload as ActivityState)
      .findLast((state) => state.state !== 'idle');
    assert.ok(started && 'startedAt' in started, 'Expected a started ride');
    const existing: string[] = [];
    // Minimal valid JPEG SOI + EOI bytes for test storage.
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);
    for (let i = 0; i < count; i += 1) {
      const path = screenshotPath(started.startedAt, existing);
      existing.push(path);
      await this.memoryFiles.write(path, jpeg);
    }
  },
);

Then('the debriefing media strip has no surrounding panel box', async function (this: RidrsWorld) {
  const screen = await debriefing(this);
  await waitFor(() => {
    const strip = within(screen).getByTestId('debriefing-media');
    assert.equal(
      strip.classList.contains('db-panel'),
      false,
      'Media strip must not use .db-panel box',
    );
    const style = strip.ownerDocument.defaultView?.getComputedStyle(strip);
    assert.notEqual(style?.borderTopStyle, 'solid');
    assert.equal(style?.backgroundImage ?? '', '');
  });
});

Then(
  'the debriefing media strip marks {string} to save',
  async function (this: RidrsWorld, expectedCsv: string) {
    const screen = await debriefing(this);
    const expected = expectedCsv.split(',').map((item) => item.trim());
    await waitFor(() => {
      const strip = within(screen).getByTestId('debriefing-media');
      const saved = [
        ...strip.querySelectorAll<HTMLElement>('[role="checkbox"][aria-checked="true"]'),
      ].map((box) => {
        assert.match(plain(box.textContent), /^Save image\b/);
        return box.dataset.mediaTitle ?? '';
      });
      const discarded = [
        ...strip.querySelectorAll<HTMLElement>('[role="checkbox"][aria-checked="false"]'),
      ];
      for (const box of discarded) {
        assert.match(plain(box.textContent), /^Don't save\b/);
      }
      assert.deepEqual(saved, expected);
    });
  },
);

When(
  'I toggle saving {string} in the debriefing',
  async function (this: RidrsWorld, mediaTitle: string) {
    const screen = await debriefing(this);
    const box = await waitFor(() => {
      const strip = within(screen).getByTestId('debriefing-media');
      const found = [...strip.querySelectorAll<HTMLElement>('[role="checkbox"]')].find(
        (el) => el.dataset.mediaTitle === mediaTitle,
      );
      assert.ok(found, `No media checkbox "${mediaTitle}"`);
      return found;
    });
    fireEvent.click(box);
    await this.settle();
  },
);

Then("the memory storage keeps the ride's data screenshot", async function (this: RidrsWorld) {
  await waitFor(() => {
    const files = [...(this.memoryFiles?.files.keys() ?? [])];
    assert.ok(
      files.some((path) => /^recordings\/ride-\d{8}T\d{6}Z-data\.jpg$/.test(path)),
      `Expected a ride data screenshot among ${files.join(', ')}`,
    );
  });
});

Then(
  'the memory storage keeps {int} ride screenshot',
  async function (this: RidrsWorld, expectedCount: number) {
    await waitFor(() => {
      const files = [...(this.memoryFiles?.files.keys() ?? [])].filter((path) =>
        /^recordings\/ride-\d{8}T\d{6}Z-screenshot_\d+\.jpg$/.test(path),
      );
      assert.equal(files.length, expectedCount, `Got ride screenshots: ${files.join(', ')}`);
    });
  },
);

Then(
  'the debriefing peak effort {string} shows {string}',
  async function (this: RidrsWorld, windowKey: string, expected: string) {
    const screen = await debriefing(this);
    await waitFor(() => {
      const cell = screen.querySelector<HTMLElement>(`[data-peak="${windowKey}"] [data-value]`);
      assert.ok(cell, `No peak effort "${windowKey}"`);
      assert.equal(plain(cell.textContent), expected);
    });
  },
);

Then(
  'the debriefing shows neither {string} nor {string}',
  async function (this: RidrsWorld, first: string, second: string) {
    const screen = await debriefing(this);
    await this.settle();
    const content = plain(screen.textContent);
    assert.equal(content.includes(first), false, `Did not expect "${first}" in debriefing`);
    assert.equal(content.includes(second), false, `Did not expect "${second}" in debriefing`);
  },
);
