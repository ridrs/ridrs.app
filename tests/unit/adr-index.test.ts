// SPDX-License-Identifier: AGPL-3.0-or-later

// The ADR index lists every ADR, and no number is taken a third time (ADR 0145).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DECISIONS = join(import.meta.dirname, '../../docs/decisions');
const adrs = readdirSync(DECISIONS).filter((name) => /^\d{4}-.+\.md$/.test(name));
const index = readFileSync(join(DECISIONS, 'README.md'), 'utf8');

/** Numbers used twice before the index existed; they keep their numbers. */
const USED_TWICE = ['0052', '0053', '0054', '0055', '0056', '0057', '0088', '0098'];

describe('the ADR index', () => {
  it.each(adrs)('links %s', (adr) => {
    expect(index).toContain(`](${adr})`);
  });

  it('links no ADR that does not exist', () => {
    const linked = [...index.matchAll(/\]\((\d{4}-[^)]+\.md)\)/g)].map((match) => match[1] ?? '');
    expect(linked.filter((adr) => !adrs.includes(adr))).toEqual([]);
  });

  it('has no number used twice beyond the known ones', () => {
    const counts = new Map<string, number>();
    for (const adr of adrs) counts.set(adr.slice(0, 4), (counts.get(adr.slice(0, 4)) ?? 0) + 1);
    const twice = [...counts].filter(([, count]) => count > 1).map(([number]) => number);
    expect(twice).toEqual(USED_TWICE);
  });
});
