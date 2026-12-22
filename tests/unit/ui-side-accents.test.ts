// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { sideAccents } from '../../scripts/lib/ui-side-accents.ts';

describe('curved left accents', () => {
  it.each([
    'border-left: 3px solid var(--ridrs-danger)',
    'border-inline-start-color: cyan',
    'border-left-width: 0.25rem',
    'border-width: 1px 1px 1px 4px',
    'border-color: transparent transparent transparent var(--accent)',
    'box-shadow: inset 3px 0 var(--ridrs-info)',
    'box-shadow: inset 3px 0 0 var(--lit), inset 0 0 0 1px gray',
    'box-shadow: 3px 0 0 cyan inset',
    'box-shadow: inset var(--size) 0 cyan',
    'box-shadow: inset cyan 3px 0 0',
    `box-shadow: inset \${width}px 0 currentColor`,
  ])('reports %s on a rounded card', (declaration) => {
    expect(
      sideAccents(`.card { border-radius: var(--ridrs-radius, 12px);\n  ${declaration}; }`),
    ).toEqual([2]);
  });

  it.each([
    '.row { border-radius:8px }\n.row[aria-selected="true"] {box-shadow:inset 3px 0 lime}',
    '.row { border-radius:8px }\n.row.bad { border-left:3px solid red }',
    '.a, .b {border-radius:8px}\n.b:hover {border-left-color:cyan}',
    "style={{ borderRadius: 12,\n borderLeft: '4px solid red' }}",
    "const row = {borderRadius: 8};\nconst busy = {...row, boxShadow: 'inset 3px 0 cyan'}",
    '.card { border-top-left-radius: 12px;\n border-inline-start: 3px solid red }',
  ])('finds the accent in state rules and inline styles in %s', (source) => {
    expect(sideAccents(source)).toEqual([2]);
  });

  it.each([
    '.card {border-radius:8px; border: 2px solid cyan; outline: 3px solid cyan}',
    '.card {border-radius:8px; border-left:0; box-shadow:inset 0 0 0 1px cyan}',
    '.card {border-radius:8px; box-shadow: inset 0 -2px 0 red}',
    '.row {border-left:3px solid cyan}',
    '.row {border-radius:0 10px 10px 0; border-left:3px solid cyan}',
    '.row {border-radius:0; box-shadow:inset 3px 0 red}',
    '.card {border-radius:8px} .card .row {border-left:3px solid red}',
    '.card {border-radius:8px} .card::before {width:4px; background:red; inset:0 auto 0 0}',
    '.wk-block-spine {left:0; width:6px; border-radius:2px; background:orange}',
    '.wk-tint {box-shadow: inset -2px 0 cyan}',
    '/* .old { border-radius: 8px; border-left: 3px solid red; } */',
  ])('allows straight lines, full frames and independent markers in %s', (source) => {
    expect(sideAccents(source)).toEqual([]);
  });
});
