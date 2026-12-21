// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { searchNames, workoutFilters } from './catalogue.ts';

describe('training catalogue search', () => {
  const names = ['Col de Prémol', 'Marburg - Lahntal', 'Lahntal - Marburg', 'Sweet Spot 3×12'];
  const catalogue = names.map((name) => ({ name }));
  const find = (query: string) =>
    searchNames(catalogue, query, () => true).map((item) => item.name);

  it('folds accents, multiplication signs and case in any word order', () => {
    expect(find('  preMol   COL ')).toEqual(['Col de Prémol']);
    expect(find('3X12 sweet')).toEqual(['Sweet Spot 3×12']);
    expect(find('spot col')).toEqual([]);
  });

  it('keeps catalogue order and takes a route separator literally', () => {
    expect(find('lahntal marburg')).toEqual(['Marburg - Lahntal', 'Lahntal - Marburg']);
    expect(find('marburg -')).toEqual(['Marburg - Lahntal']);
    expect(find('- marburg')).toEqual(['Lahntal - Marburg']);
  });

  it('keeps the eligibility predicate on an empty query', () => {
    expect(searchNames(catalogue, ' ', (item) => item.name.startsWith('Col'))).toEqual([
      catalogue[0],
    ]);
  });

  it('offers only folders that narrow the choices, ignoring the no-workout row', () => {
    const row = { key: 'a', name: 'A', content: () => ({ facts: [] }) };
    const items = [
      row,
      { ...row, filters: ['library', 'folder/Hills'] },
      { ...row, filters: ['library', 'folder/Test'] },
    ];
    expect(
      workoutFilters(items, [{ folder: 'Test' }, { folder: 'Hills' }, { folder: 'Test' }], {
        planned: 'Planned',
        library: 'Library',
      }),
    ).toEqual([
      { id: 'folder/Hills', label: 'Hills' },
      { id: 'folder/Test', label: 'Test' },
    ]);
  });
});
