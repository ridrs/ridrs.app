// SPDX-License-Identifier: AGPL-3.0-or-later

import { WORKOUT_FOCUSES } from '@ridrs/contracts';
import { Toggle } from '@ridrs/ui-preview';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { SelectionIcon } from '../icons.tsx';
import type { Messages } from './i18n/index.ts';
import { rangeLabel, SearchRange } from './range.tsx';
import type { Filters } from './training.ts';

type Sources = readonly { provider: string; label: string }[];

export function activeFilters(
  text: Messages,
  filters: Filters,
  sources: Sources,
  change: (next: Filters) => void,
) {
  const active: { label: string; remove: () => void }[] = [];
  function add(key: keyof Filters, title: string, value?: string) {
    active.push({
      label: value ? `${title}: ${value}` : title,
      remove: () => {
        const next = { ...filters };
        delete next[key];
        change(next);
      },
    });
  }
  const {
    minutes,
    distance,
    ascent,
    grade,
    terrain,
    country,
    history,
    offline,
    load,
    goal,
    provider,
    zone,
  } = filters;
  if (minutes) add('minutes', text.time, rangeLabel(minutes, 'min'));
  if (distance) add('distance', text.distance, rangeLabel(distance, 'km'));
  if (ascent) add('ascent', text.ascent, rangeLabel(ascent, 'm'));
  if (grade) add('grade', text.grade, rangeLabel(grade, '%'));
  if (terrain) add('terrain', text.terrain, text[terrain]);
  if (country) add('country', text.country, text.countries[country] ?? country);
  if (history) add('history', text.history, history === 'new' ? text.fresh : text.ridden);
  if (offline) add('offline', text.offlineOnly);
  if (load) add('load', text.load, rangeLabel(load, 'TSS'));
  if (goal) add('goal', text.goal, text.goals[goal]);
  if (provider)
    add('provider', text.source, sources.find((s) => s.provider === provider)?.label ?? provider);
  if (zone) add('zone', text.zone, `Z${zone}`);
  return active;
}

export function SearchFilters({
  text,
  kind,
  filters,
  change,
  countries,
  zones,
  history,
  sources,
  extra,
}: {
  readonly text: Messages;
  readonly kind: 'route' | 'workout';
  readonly filters: Filters;
  readonly change: (next: Filters) => void;
  readonly countries: string[];
  readonly sources: Sources;
  readonly extra?: ReactNode;
  readonly zones: number;
  readonly history: boolean;
}) {
  const [open, setOpen] = useState<keyof Filters>();
  const menu = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    menu.current?.querySelector('.se-choices')?.scrollIntoView?.({ block: 'nearest' });
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(undefined);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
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
      <fieldset
        className="se-group"
        aria-label={title}
        ref={expanded ? menu : undefined}
        onKeyDown={(event) => {
          if (!expanded) return;
          if (event.key === 'Escape' || event.key === 'Backspace') {
            event.preventDefault();
            trigger?.focus();
            setOpen(undefined);
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
            const next =
              buttons.indexOf(event.target as HTMLButtonElement) +
              (event.key === 'ArrowDown' ? 1 : -1);
            buttons[(next + buttons.length) % buttons.length]?.focus();
          }
        }}
      >
        <button
          type="button"
          className="se-pick"
          ref={(el) => {
            trigger = el;
          }}
          aria-label={title}
          aria-expanded={expanded}
          aria-description={selected ? label(selected) : text.any}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            setOpen(expanded ? undefined : key);
          }}
        >
          <span>{title}</span>
          <strong data-active={!!selected}>{selected ? label(selected) : text.any}</strong>
        </button>
        {expanded && (
          <div className="se-choices">
            {[undefined, ...values].map((value) => {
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
                  {selected === value && <SelectionIcon name="check" />}
                </Toggle>
              );
            })}
          </div>
        )}
      </fieldset>
    );
  }
  return (
    <>
      <div className="se-filters" data-kind={kind}>
        <div className="se-column">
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
          <div className="se-budgets">
            {[30, 60, 90].map((to) => (
              <Toggle
                key={to}
                className="pv-chip pv-sm"
                label={text.upTo(to)}
                on={!filters.minutes?.from && filters.minutes?.to === to}
                onChange={(on) => choose('minutes', on ? { to } : undefined)}
              >
                ≤ {to} min
              </Toggle>
            ))}
          </div>
        </div>
        {kind === 'route' ? (
          <>
            <div className="se-column">
              <SearchRange
                text={text}
                title={text.distance}
                unit="km"
                step={1}
                interval={20}
                value={filters.distance}
                change={(n) => choose('distance', n)}
              />
              {group('terrain', text.terrain, ['flat', 'hilly'], (v) => text[v])}
            </div>
            <div className="se-column">
              <SearchRange
                text={text}
                title={text.ascent}
                unit="m"
                step={25}
                interval={250}
                value={filters.ascent}
                change={(n) => choose('ascent', n)}
              />
              {group('country', text.country, countries, (v) => text.countries[v] ?? v)}
            </div>
            <div className="se-column">
              <SearchRange
                text={text}
                title={text.grade}
                unit="%"
                step={1}
                interval={2}
                value={filters.grade}
                change={(n) => choose('grade', n)}
              />
              {history &&
                group('history', text.history, ['ridden', 'new'], (v) =>
                  v === 'new' ? text.fresh : text.ridden,
                )}
            </div>
          </>
        ) : null}
        {kind === 'workout' ? (
          <>
            <div className="se-column">
              <SearchRange
                text={text}
                title={text.load}
                unit="TSS"
                step={1}
                interval={50}
                value={filters.load}
                change={(n) => choose('load', n)}
              />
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
            </div>
            <div className="se-column se-categories">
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
            </div>
          </>
        ) : null}
      </div>
      {kind === 'route' && (
        <div className="se-switches">
          <Toggle
            className="se-switch"
            label={text.offlineOnly}
            on={!!filters.offline}
            onChange={(on) => choose('offline', on || undefined)}
          />
          {extra}
        </div>
      )}
    </>
  );
}
