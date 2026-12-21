// SPDX-License-Identifier: AGPL-3.0-or-later

import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { SearchField } from '../search.tsx';
import { SEARCH_FIELD_CSS } from '../style.ts';
import { SearchFilters } from './filters.tsx';
import { messages } from './i18n/index.ts';
import { CSS } from './style.ts';
import type { Filters } from './training.ts';

export { messages as areaMessages };

const pictures = {
  route: new URL('./assets/pictures/pass.webp', import.meta.url).href,
  workout: new URL('./assets/pictures/velodrome.webp', import.meta.url).href,
};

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
    reset: () => set((previous) => ({ ...previous, query: '', filters: {} })),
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
  extraCount = 0,
  note,
  onReset,
}: {
  readonly ctx: UiContext;
  readonly kind: keyof typeof pictures;
  readonly resultSelector: string;
  readonly search: ReturnType<typeof useAreaSearch>;
  readonly count: number;
  readonly children: ReactNode;
  readonly countries?: string[];
  readonly history?: boolean;
  readonly zones?: number;
  readonly sources?: readonly { provider: string; label: string }[];
  readonly extra?: ReactNode;
  readonly extraCount?: number;
  readonly note?: ReactNode;
  readonly onReset?: () => void;
}) {
  const text = useMessages(ctx, messages);
  const page = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const total = Object.keys(search.filters).length + extraCount;
  const show = search.active || total > 0 || search.expanded;
  const reveal = () => {
    const node = page.current;
    if (node && node.getBoundingClientRect().top > window.innerHeight * 0.35)
      node.scrollIntoView?.({ block: 'start' });
  };
  return (
    <div ref={page} className="se-page">
      <style>
        {SEARCH_FIELD_CSS}
        {CSS}
      </style>
      <form
        onSubmit={(event) => event.preventDefault()}
        className="se-toolbar"
        aria-label={text.placeholder[kind]}
      >
        <img
          className="se-panorama"
          alt=""
          data-kind={kind}
          data-testid="search-panorama"
          src={pictures[kind]}
        />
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
        <button
          ref={toggle}
          type="button"
          className="pv-button"
          aria-label={text.filters}
          aria-expanded={search.expanded}
          onClick={() => {
            if (!search.expanded) reveal();
            search.toggle();
          }}
        >
          {text.filters}
          {total ? ` (${total})` : ''}
          <span className="se-chevron" />
        </button>
      </form>
      <div className="se-layout" data-expanded={search.expanded}>
        {search.expanded && (
          <aside className="se-options" aria-label={text.filters}>
            <SearchFilters
              text={text}
              kind={kind}
              filters={search.filters}
              change={search.change}
              countries={countries}
              zones={zones}
              history={history}
              sources={sources}
            />
            {extra}
            {note}
          </aside>
        )}
        <div className="se-matches" ref={results} data-testid="search-results">
          {show && (
            <div className="se-summary">
              <strong role="status">{text.matches(count)}</strong>
              {!count && <span>{text.empty}</span>}
              <button
                className="pv-button"
                type="button"
                onClick={() => {
                  search.reset();
                  onReset?.();
                  field.current?.focus();
                }}
              >
                {text.reset}
              </button>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
