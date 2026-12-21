// SPDX-License-Identifier: AGPL-3.0-or-later

import { WORKOUT_FOCUSES } from '@ridrs/contracts';
import { Toggle } from '@ridrs/ui-preview';
import { useState } from 'react';
import type { Messages } from './i18n/index.ts';
import { SearchRange } from './range.tsx';
import type { Filters } from './training.ts';

export function SearchFilters({
  text,
  kind,
  filters,
  change,
  countries,
  zones,
  history,
  sources,
}: {
  readonly text: Messages;
  readonly kind: 'route' | 'workout';
  readonly filters: Filters;
  readonly change: (next: Filters) => void;
  readonly countries: string[];
  readonly sources: readonly { provider: string; label: string }[];
  readonly zones: number;
  readonly history: boolean;
}) {
  const [open, setOpen] = useState<keyof Filters>();
  function choose<K extends keyof Filters>(key: K, value: Filters[K] | undefined) {
    const next = { ...filters };
    if (value === undefined) delete next[key];
    else next[key] = value;
    change(next);
  }
  function group<K extends keyof Filters>(
    key: K,
    title: string,
    values: readonly NonNullable<Filters[K]>[],
    label: (value: NonNullable<Filters[K]>) => string,
  ) {
    if (!values.length) return null;
    const selected = filters[key];
    const expanded = open === key;
    let trigger: HTMLButtonElement | null;
    return (
      <fieldset className="se-group" aria-label={title}>
        <button
          type="button"
          className="se-pick"
          ref={(el) => {
            trigger = el;
          }}
          aria-label={title}
          aria-expanded={expanded}
          aria-description={selected ? label(selected) : text.any}
          onClick={() => setOpen(expanded ? undefined : key)}
        >
          <span>{title}</span>
          <strong data-active={!!selected}>{selected ? label(selected) : text.any}</strong>
        </button>
        {expanded &&
          [undefined, ...values].map((value) => {
            const name = value === undefined ? text.any : label(value);
            return (
              <Toggle
                className="se-choice"
                key={String(value)}
                label={`${title}: ${name}`}
                on={selected === value}
                onChange={(on) => {
                  choose(key, on ? value : undefined);
                  setOpen(undefined);
                  trigger?.focus();
                }}
              >
                {name}
              </Toggle>
            );
          })}
      </fieldset>
    );
  }
  return (
    <div className="se-filters">
      <SearchRange
        text={text}
        title={text.time}
        unit="min"
        step={5}
        interval={30}
        longInterval={120}
        value={filters.minutes}
        change={(n) => choose('minutes', n)}
      />
      {kind === 'route' ? (
        <>
          <SearchRange
            text={text}
            title={text.distance}
            unit="km"
            step={1}
            interval={20}
            value={filters.distance}
            change={(n) => choose('distance', n)}
          />
          <SearchRange
            text={text}
            title={text.ascent}
            unit="m"
            step={25}
            interval={250}
            value={filters.ascent}
            change={(n) => choose('ascent', n)}
          />
          <SearchRange
            text={text}
            title={text.grade}
            unit="%"
            step={1}
            interval={2}
            value={filters.grade}
            change={(n) => choose('grade', n)}
          />
          {group('terrain', text.terrain, ['flat', 'hilly'], (v) => text[v])}
          {group('country', text.country, countries, (v) => text.countries[v] ?? v)}
          {history &&
            group('history', text.history, ['ridden', 'new'], (v) =>
              v === 'new' ? text.fresh : text.ridden,
            )}
          <Toggle
            className="se-switch"
            label={text.offlineOnly}
            on={!!filters.offline}
            onChange={(on) => choose('offline', on || undefined)}
          />
        </>
      ) : null}
      {kind === 'workout' ? (
        <>
          <SearchRange
            text={text}
            title={text.load}
            unit="TSS"
            step={1}
            interval={50}
            value={filters.load}
            change={(n) => choose('load', n)}
          />
          {group('goal', text.goal, WORKOUT_FOCUSES, (v) => text.goals[v])}
          {(sources.length > 1 || filters.provider) &&
            group(
              'provider',
              text.source,
              [
                ...new Set([
                  ...sources.map((s) => s.provider),
                  ...(filters.provider ? [filters.provider] : []),
                ]),
              ],
              (v) => sources.find((s) => s.provider === v)?.label ?? v,
            )}
          {zones ? (
            group(
              'zone',
              text.zone,
              Array.from({ length: zones }, (_, i) => i + 1),
              (z) => `Z${z}`,
            )
          ) : (
            <p className="pv-muted">{text.noFtp}</p>
          )}
        </>
      ) : null}
    </div>
  );
}
