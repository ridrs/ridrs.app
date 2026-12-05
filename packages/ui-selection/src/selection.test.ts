// SPDX-License-Identifier: AGPL-3.0-or-later

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type SelectionFilter, type SelectionMessages, SelectionView } from './selection.tsx';

const en: SelectionMessages = {
  locale: 'en',
  confirm: 'Confirm',
  selected: 'Selected:',
  filter: 'Filter',
  all: 'All',
  nothingMatches: 'Nothing matches your search.',
  aiMark: 'AI',
  aiPictureShort: 'AI picture',
  selection: {
    route: { title: 'Select route', subtitle: 'Choose a road.', search: 'Search routes' },
    workout: { title: 'Select workout', subtitle: 'Choose a training.', search: 'Search workouts' },
  },
};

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
      cancelLabel: 'Cancel',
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
