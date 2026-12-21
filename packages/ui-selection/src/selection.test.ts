// SPDX-License-Identifier: AGPL-3.0-or-later

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type SelectionFilter, type SelectionMessages, SelectionView } from './selection.tsx';

const en: SelectionMessages = {
  locale: 'en',
  clearSearch: 'Clear search',
  matches: (n) => String(n),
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

const html = (filters: readonly SelectionFilter[], defaultFilter?: string) =>
  renderToStaticMarkup(
    createElement(SelectionView, {
      kind: 'route',
      text: en,
      hint: undefined,
      items: [{ key: 'a', name: 'A', filters: ['here'], content: () => ({ facts: ['1 km'] }) }],
      filters,
      ...(defaultFilter ? { defaultFilter } : {}),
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

  it('draws the filters as the shared chips and the footer with the shared buttons', () => {
    const markup = html([{ id: 'here', label: 'Here' }]);
    expect(markup).toContain('class="pv-chip" aria-pressed="false">Here<');
    expect(markup).toContain('class="br-footer pv-dialog-foot"');
    expect(markup).toMatch(/class="pv-button pv-lg"[^>]*>.*Cancel</);
    expect(markup).toMatch(/class="pv-button pv-primary pv-lg"[^>]*disabled/);
    expect(markup).not.toMatch(/br-(filter|button|back|primary)"/);
  });

  it('opens with the default filter on, where it is offered', () => {
    const markup = html([{ id: 'here', label: 'Here' }], 'here');
    expect(markup).toContain('aria-pressed="false">All<');
    expect(markup).toContain('aria-pressed="true">Here<');
  });

  it('opens with All where the default filter is not offered', () => {
    expect(html([], 'here')).not.toContain('br-filters');
  });

  it('offers no filters where none is useful', () => {
    expect(html([])).not.toContain('br-filters');
  });
});
