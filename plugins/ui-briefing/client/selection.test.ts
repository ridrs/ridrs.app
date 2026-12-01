// SPDX-License-Identifier: AGPL-3.0-or-later

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { en } from './i18n/en.ts';
import { type SelectionFilter, SelectionView } from './selection.tsx';

const html = (filters: readonly SelectionFilter[]) =>
  renderToStaticMarkup(
    createElement(SelectionView, {
      kind: 'route',
      text: en,
      hint: undefined,
      items: [{ key: 'a', name: 'A', filters: ['here'], content: () => ({ facts: ['1 km'] }) }],
      filters,
      committed: undefined,
      credits: [],
      cancelLabel: en.cancel,
      onCancel: () => {},
      onConfirm: () => {},
    }),
  );

describe('SelectionView', () => {
  it('offers All and the filter where a single one is useful', () => {
    const markup = html([{ id: 'here', label: 'Here' }]);
    expect(markup).toContain('aria-pressed="true">All<');
    expect(markup).toContain('aria-pressed="false">Here<');
  });

  it('offers no filters where none is useful', () => {
    expect(html([])).not.toContain('br-filters');
  });
});
