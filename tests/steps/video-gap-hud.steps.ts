// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';

async function gapView() {
  const { createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const { GapHud } = await import('../../plugins/ui-world-route/client/gap-hud.tsx');
  const { de } = await import('../../plugins/ui-world-route/client/i18n/de.ts');
  const area = document.body.appendChild(document.createElement('div'));
  const root = createRoot(area);
  let jumps = 0;
  let back: (() => void) | undefined;
  const onBack = (cb: () => void) => {
    back = cb;
    return () => {
      back = undefined;
    };
  };
  const skip = () => {
    jumps++;
  };
  return {
    area,
    show(metres: number, available = true, running = true, following = true) {
      const gap = metres
        ? { metres, following, end: 800, skip: available ? skip : undefined }
        : undefined;
      flushSync(() => root.render(createElement(GapHud, { gap, text: de, onBack, running })));
    },
    click(name: string) {
      const button = [...area.querySelectorAll('button')].find((b) => b.textContent === name);
      assert.ok(button, name);
      flushSync(() => {
        button.focus();
        button.click();
      });
    },
    cancel: () => flushSync(() => back?.()),
    jumps: () => jumps,
    close() {
      root.unmount();
      area.remove();
    },
  };
}

Then(
  'a gap counts down in the middle while skipping is a separate lower left control',
  async () => {
    const v = await gapView();
    try {
      v.show(33);
      const label = v.area.querySelector<HTMLElement>('[data-testid="gap-countdown"]');
      assert.ok(label);
      assert.equal(label.textContent, 'Video wird in 33 m fortgesetzt');
      assert.equal(label.style.left, '50%');
      assert.equal(label.style.top, '50%');
      assert.equal(label.style.pointerEvents, 'none');
      assert.equal(label.querySelector('button'), null);
      const button = v.area.querySelector<HTMLButtonElement>(
        '[data-ride-controls="bottom-left"] button',
      );
      assert.ok(button);
      assert.equal(button.textContent, 'Lücke überspringen');
      assert.equal(button.style.height, '44px');
      assert.equal(v.area.querySelectorAll('button').length, 1);
      assert.notEqual(document.activeElement, button);
      v.show(32);
      assert.equal(label.textContent, 'Video wird in 32 m fortgesetzt');
      v.show(1, false);
      assert.equal(label.textContent, 'Video wird in 1 m fortgesetzt');
      assert.equal(v.area.querySelector('button'), null);
      v.show(10, false, true, false);
      assert.equal(label.textContent, 'Keine Aufnahme');
      v.show(0);
      assert.equal(v.area.textContent, '');
    } finally {
      v.close();
    }
  },
);

Then('the gap can be skipped only after a confirmation that still applies', async () => {
  const v = await gapView();
  try {
    v.show(340);
    v.click('Lücke überspringen');
    assert.equal(document.activeElement?.textContent, 'Weiterfahren');
    assert.match(v.area.textContent ?? '', /GPS- und Höhenwerte/);
    v.cancel();
    assert.equal(document.activeElement?.textContent, 'Lücke überspringen');
    v.click('Lücke überspringen');
    v.click('Weiterfahren');
    assert.equal(v.jumps(), 0);
    v.click('Lücke überspringen');
    v.show(310, true, false);
    assert.equal(v.area.textContent, '');
    v.show(310);
    assert.equal(v.area.querySelectorAll('button').length, 1);
    v.click('Lücke überspringen');
    v.show(300);
    v.click('Jetzt überspringen');
    assert.equal(v.jumps(), 1);
    v.show(0);
    assert.equal(v.area.textContent, '');
  } finally {
    v.close();
  }
});
