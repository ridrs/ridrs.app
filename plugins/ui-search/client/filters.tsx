// SPDX-License-Identifier: AGPL-3.0-or-later

import { WORKOUT_FOCUSES } from '@ridrs/contracts';
import { DurationStepper, Toggle } from '@ridrs/ui-preview';
import type { ResultKind } from './catalogue.ts';
import type { Messages } from './i18n/index.ts';
import type { Filters } from './training.ts';

const LENGTHS = Array.from({ length: 73 }, (_, index) => index * 300);
const BUDGETS = [30, 45, 60, 90];

export function SearchFilters({ text, kind, filters, change, countries, zones, history }: {
  readonly text: Messages;
  readonly kind: ResultKind | undefined;
  readonly filters: Filters;
  readonly change: (next: Filters) => void;
  readonly countries: string[];
  readonly zones: number;
  readonly history: boolean;
}) {
  function choose<K extends keyof Filters>(key: K, value: Filters[K] | undefined) {
    const next = { ...filters };
    if (value === undefined) delete next[key];
    else next[key] = value;
    change(next);
  }
  function group<K extends keyof Filters>(key: K, title: string, values: readonly NonNullable<Filters[K]>[],
    label: (value: NonNullable<Filters[K]>) => string) {
    if (!values.length) return null;
    return (
      <div className="pv-row se-group" role="group" aria-label={title}>
        <span className="pv-muted">{title}</span>
        {values.map((value) => (
          <Toggle className="pv-chip pv-sm" key={String(value)} label={`${title}: ${label(value)}`} on={filters[key] === value}
            onChange={(on) => choose(key, on ? value : undefined)}>{label(value)}</Toggle>
        ))}
      </div>
    );
  }
  return (
    <div className="se-filters">
      <div className="pv-row se-group" role="group" aria-label={text.time}>
        <span className="pv-muted">{text.time}</span>
        {BUDGETS.map((n) => <Toggle className="pv-chip pv-sm" key={n} label={`${n} min`} on={filters.minutes === n}
          onChange={(on) => choose('minutes', on ? n : undefined)} />)}
        <DurationStepper label={text.time} choices={LENGTHS} value={(filters.minutes ?? 0) * 60}
          onChange={(seconds) => choose('minutes', seconds ? seconds / 60 : undefined)}
          format={(seconds) => seconds ? `${seconds / 60} min` : text.any}
          shorter={text.shorter} longer={text.longer} />
      </div>
      {kind === 'route' ? <>
        {group('terrain', text.terrain, ['flat', 'hilly'], (v) => text[v])}
        {group('country', text.country, countries, (v) => text.countries[v] ?? v)}
        {group('distance', text.distance, [15, 30, 60, 100], (n) => `≤ ${n} km`)}
        {group('ascent', text.ascent, [250, 500, 1000, 1500], (n) => `≤ ${n} m`)}
        {group('grade', text.grade, [3, 5, 8, 12], (n) => `≤ ${n} %`)}
        {history && group('history', text.history, ['ridden', 'new'], (v) => v === 'new' ? text.fresh : text.ridden)}
        <div className="pv-row">
          <Toggle label={text.offlineOnly} on={!!filters.offline} onChange={(on) => choose('offline', on || undefined)} />
        </div>
      </> : null}
      {kind === 'workout' ? <>
        {group('goal', text.goal, WORKOUT_FOCUSES, (v) => text.goals[v])}
        {group('load', text.load, ['low', 'medium', 'high'], (v) =>
          ({ low: '≤ 50 TSS', medium: '51–100 TSS', high: '> 100 TSS' })[v])}
        {zones ? group('zone', text.zone, Array.from({ length: zones }, (_, i) => i + 1), (z) => `Z${z}`)
          : <p className="pv-muted">{text.noFtp}</p>}
      </> : null}
    </div>
  );
}
