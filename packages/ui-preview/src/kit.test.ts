// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment happy-dom

import { act, Fragment, createElement as h, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BackPill,
  Button,
  buttonClass,
  Chip,
  DialogFooter,
  DialogHeader,
  IconButton,
} from './kit.tsx';
import { KIT_CSS } from './kit-style.ts';
import { PREVIEW_CSS } from './style.ts';
import { TOKENS } from './tokens.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;

async function render(node: ReactNode): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return container;
}

afterEach(() => container?.remove());

describe('the shared controls', () => {
  it('name a button by its variant and size, secondary and md by default', () => {
    expect(buttonClass()).toBe('pv-button');
    expect(buttonClass('primary', 'lg')).toBe('pv-button pv-primary pv-lg');
    expect(buttonClass('danger', 'sm', 'x-own')).toBe('pv-button pv-danger pv-sm x-own');
  });

  it('draw a button that does not submit a form unless asked', async () => {
    const root = await render(h(Button, { variant: 'primary', onClick: () => {} }, 'Save'));
    const button = root.querySelector('button');
    expect(button?.className).toBe('pv-button pv-primary');
    expect(button?.type).toBe('button');
    expect(button?.textContent).toBe('Save');
  });

  it('name an icon button by its label and mark a selected chip as pressed', async () => {
    const root = await render(
      h(
        Fragment,
        null,
        h(IconButton, { label: 'Favourite', icon: 'data:,' }),
        h(Chip, { pressed: true }, 'Flat'),
        h(BackPill, null, 'Garage'),
      ),
    );
    const [icon, chip, back] = root.querySelectorAll('button');
    expect(icon?.getAttribute('aria-label')).toBe('Favourite');
    expect(icon?.className).toBe('pv-icon');
    expect(chip?.getAttribute('aria-pressed')).toBe('true');
    expect(back?.className).toBe('pv-button pv-back-pill');
  });

  it('give a dialog a header with its title, a sub view a smaller one, and a footer with start and end', async () => {
    const root = await render(
      h(
        Fragment,
        null,
        h(DialogHeader, {
          title: 'Garage',
          intro: 'Weight and gears',
          actions: h(Button, null, 'Edit'),
        }),
        h(DialogHeader, { title: 'Drivetrain editor', sub: true }, h(BackPill, null, 'Garage')),
        h(
          DialogFooter,
          { start: h(Button, { variant: 'link' }, 'Reset') },
          h(Button, null, 'Cancel'),
          h(Button, { variant: 'primary' }, 'Save changes'),
        ),
      ),
    );
    const [main, sub] = root.querySelectorAll('header');
    expect(main?.querySelector('h1')?.textContent).toBe('Garage');
    expect(main?.hasAttribute('data-sub')).toBe(false);
    expect(main?.querySelector('.pv-dialog-intro')?.textContent).toBe('Weight and gears');
    expect(sub?.hasAttribute('data-sub')).toBe(true);
    expect(sub?.querySelector('.pv-dialog-over .pv-back-pill')).not.toBeNull();
    const footer = root.querySelector('footer.pv-dialog-foot');
    expect(
      [...(footer?.querySelectorAll('.pv-dialog-foot-end button') ?? [])].map((b) => b.textContent),
    ).toEqual(['Cancel', 'Save changes']);
  });

  it('keep the values in one place: the tokens name every size the controls use', () => {
    for (const token of [...KIT_CSS.matchAll(/var\((--ridrs-[a-z0-9-]+)/g)].map(
      (match) => match[1],
    )) {
      expect(TOKENS, token).toContain(`${token}:`);
    }
    expect(PREVIEW_CSS.startsWith(KIT_CSS)).toBe(true);
  });
});
