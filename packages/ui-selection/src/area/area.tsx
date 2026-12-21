// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SelectionIcon } from '../icons.tsx';
import { SearchField } from '../search.tsx';
import { SEARCH_FIELD_CSS } from '../style.ts';
import { activeFilters, SearchFilters } from './filters.tsx';
import { messages } from './i18n/index.ts';
import { CSS } from './style.ts';
import type { Filters } from './training.ts';

export { messages as areaMessages };

interface SearchState {
  query: string;
  expanded: boolean;
  filters: Filters;
}

// Each area's settings access belongs to one plugin and host. Keep navigation state
// through trips to details, without writing search terms to the rider's settings.
const searches = new WeakMap<UiContext['settings'], SearchState>();
export function useAreaSearch(ctx: UiContext) {
  const [state, set] = useState<SearchState>(
    () => searches.get(ctx.settings) ?? { query: '', filters: {}, expanded: false },
  );
  useEffect(() => {
    searches.set(ctx.settings, state);
  }, [ctx.settings, state]);
  return {
    ...state,
    active: !!state.query.trim() || Object.keys(state.filters).length > 0,
    change: (filters: Filters) => set((previous) => ({ ...previous, filters })),
    type: (query: string) => set((previous) => ({ ...previous, query })),
    toggle: () => set((previous) => ({ ...previous, expanded: !previous.expanded })),
    reset: (query = '') => set((previous) => ({ ...previous, query, filters: {} })),
  };
}

export function AreaSearch({
  ctx,
  kind,
  resultSelector,
  search,
  count,
  children,
  countries = [],
  history = false,
  zones = 0,
  sources = [],
  extra,
  presets = [],
  note,
  onReset,
}: {
  readonly ctx: UiContext;
  readonly kind: 'route' | 'workout';
  readonly resultSelector: string;
  readonly search: ReturnType<typeof useAreaSearch>;
  readonly count: number;
  readonly children: ReactNode;
  readonly countries?: string[];
  readonly history?: boolean;
  readonly zones?: number;
  readonly sources?: readonly { provider: string; label: string }[];
  readonly extra?: ReactNode;
  readonly presets?: readonly { label: string; remove: () => void }[];
  readonly note?: ReactNode;
  readonly onReset?: () => void;
}) {
  const text = useMessages(ctx, messages);
  const panelId = useId();
  const page = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const showResults = useRef(false);
  useLayoutEffect(() => {
    if (!showResults.current || search.expanded) return;
    showResults.current = false;
    const first = results.current?.querySelector<HTMLButtonElement>(resultSelector);
    first?.focus({ preventScroll: true });
    // The panel has just collapsed. Keep the search and the whole first card in view if they fit.
    page.current?.scrollIntoView?.({ block: 'start' });
    first?.closest('article')?.scrollIntoView?.({ block: 'nearest' });
  }, [search.expanded, resultSelector]);
  const active = [...activeFilters(text, search.filters, sources, search.change), ...presets];
  const total = active.length;
  const show = search.active || total > 0 || search.expanded;
  const reset = (query = '') => {
    search.reset(query);
    onReset?.();
    field.current?.focus();
  };
  const reveal = (smooth = false) => {
    const node = page.current;
    if (node && node.getBoundingClientRect().top > window.innerHeight * 0.35)
      node.scrollIntoView?.({
        block: 'start',
        behavior:
          smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'smooth'
            : 'instant',
      });
  };
  return (
    <div ref={page} className="se-page" data-searching={show}>
      <style>
        {SEARCH_FIELD_CSS}
        {CSS}
      </style>
      <form
        onSubmit={(event) => event.preventDefault()}
        className="se-search"
        data-expanded={search.expanded}
        aria-label={text.placeholder[kind]}
        onKeyDown={(event) => {
          if (!search.expanded || event.defaultPrevented || event.nativeEvent.isComposing) return;
          if (
            event.key === 'Escape' ||
            (event.key === 'Backspace' && event.target !== field.current)
          ) {
            toggle.current?.focus();
            // Training already handles Back by restoring the entire library.
            if (kind === 'workout') return;
            event.preventDefault();
            search.toggle();
          }
        }}
      >
        <div className="se-toolbar">
          <SearchField
            field={field}
            results={results}
            resultSelector={resultSelector}
            nextControl={toggle}
            label={text.field}
            placeholder={text.placeholder[kind]}
            clear={text.clearSearch}
            value={search.query}
            onChange={(value) => {
              if (!search.query && value) reveal();
              search.type(value);
            }}
          />
          <strong className="se-count-results" role="status">
            {text.matches(count)}
          </strong>
          <button
            ref={toggle}
            aria-controls={search.expanded ? panelId : undefined}
            type="button"
            className="pv-button"
            aria-label={text.filters}
            aria-expanded={search.expanded}
            onKeyDown={(event) => {
              if (
                event.key !== 'ArrowDown' ||
                !search.expanded ||
                event.altKey ||
                event.metaKey ||
                event.ctrlKey
              )
                return;
              // Down enters the panel from the same starting point at every width.
              const first = page.current?.querySelector<HTMLInputElement>(
                '.se-options input[type="range"]',
              );
              if (first) {
                event.preventDefault();
                first.focus();
              }
            }}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              if (!search.expanded) reveal(true);
              search.toggle();
            }}
          >
            <SelectionIcon name="filters" />
            <span className="se-filter-text">{text.filters}</span>
            {total > 0 && <span className="se-count">{total}</span>}
            <span className="se-chevron" />
          </button>
        </div>
        {!search.expanded && total > 0 && (
          <div className="se-summary">
            {active.map(({ label, remove }) => (
              <button
                type="button"
                className="pv-chip pv-sm"
                key={label}
                aria-label={text.remove(label)}
                onClick={() => {
                  remove();
                  field.current?.focus();
                }}
              >
                {label}
                <SelectionIcon name="clear" />
              </button>
            ))}
            <button className="pv-button pv-link" type="button" onClick={() => reset()}>
              {text.reset}
            </button>
          </div>
        )}
        {search.expanded && (
          <aside id={panelId} className="se-options" aria-label={text.filters}>
            <div className="se-body">
              <SearchFilters
                text={text}
                kind={kind}
                filters={search.filters}
                change={search.change}
                countries={countries}
                zones={zones}
                history={history}
                sources={sources}
                extra={extra}
              />
              <div className="se-footer">
                {note}
                <div className="se-actions">
                  <button type="button" className="pv-button pv-link" onClick={() => reset()}>
                    {text.reset}
                  </button>
                  {count > 0 && (
                    <button
                      type="button"
                      className="pv-button pv-primary se-show"
                      onClick={() => {
                        showResults.current = true;
                        search.toggle();
                      }}
                    >
                      {text.results(count)}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </aside>
        )}
      </form>
      <div className="se-matches" ref={results} data-testid="search-results">
        {show && !count && (
          <p className="se-empty">
            <SelectionIcon name="search" />
            <span>{total ? text.filteredEmpty : text.empty}</span>
            {total > 0 && !!search.query.trim() && (
              <button type="button" className="pv-button pv-sm" onClick={() => reset(search.query)}>
                {text.clearFilters}
              </button>
            )}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
