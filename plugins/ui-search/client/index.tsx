// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  ActionButton,
  DialogContent,
  DialogHeader,
  PREVIEW_CSS,
  reactComponent,
  Toggle,
  useBack,
  userDocument,
} from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { CATALOGUE, type Result, type ResultKind, search } from './catalogue.ts';
import { SearchFilters } from './filters.tsx';
import { useCatalogue } from './live.ts';
import { type Filters, findTraining, type Training } from './training.ts';
import { type Messages, messages } from './i18n/index.ts';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const SEARCH = new URL('./assets/icons/search.svg', import.meta.url).href;

const CSS = `
.se-page.pv-dialog-content { gap: var(--ridrs-space-3); }
.se-layout, .se-options, .se-matches, .se-filters, .se-results {
  display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--ridrs-space-3); }
.se-group.pv-row { gap: var(--ridrs-space-2); }
.se-group > span { flex-basis: 100%; font-size: var(--ridrs-size-small); }
.se-reset { margin-inline-start: auto; }
.se-field { box-sizing: border-box; width: 100%; min-height: 48px; padding: 10px 16px;
  border: 0; box-shadow: var(--ridrs-edge); border-radius: var(--ridrs-radius);
  background: var(--ridrs-card-quiet); color: var(--ridrs-text); font: inherit; }
.se-results .pv-open { padding: 14px 16px; box-shadow: var(--ridrs-edge); border-radius: var(--ridrs-radius);
  background: var(--ridrs-card-quiet); overflow-wrap: anywhere; scroll-margin: var(--ridrs-space-2); }
.se-results .pv-muted, .se-matches > .pv-row { font-size: var(--ridrs-size-small); line-height: 1.55; }
.se-heading { display: flex; width: 100%; justify-content: space-between; gap: var(--ridrs-space-2); }
.se-time { color: var(--ridrs-accent); font: 500 var(--ridrs-size-body) var(--ridrs-font-mono); white-space: nowrap; }
.se-count { font-size: var(--ridrs-size-title); }
@media (min-width: 930px) and (min-height: 600px) {
  .se-layout { grid-template-columns: 39% minmax(0, 1fr); gap: var(--ridrs-space-4); }
  .se-options, .se-matches { height: min(60vh, 570px); overflow: auto; padding: var(--ridrs-space-2); }
  .se-options { border-right: 1px solid var(--ridrs-line); padding-right: var(--ridrs-space-4); }
}
`;

const KINDS: readonly ResultKind[] = ['route', 'workout'];

/** The chosen kinds and the last searches that led somewhere, kept at once (ADR 0059). */
const useSearch = userDocument(
  {
    name: 'preview',
    version: 1,
    schema: z
      .object({ kinds: z.array(z.enum(['route', 'workout'])), recent: z.array(z.string()).max(5) })
      .strict(),
  },
  { kinds: [] as ResultKind[], recent: [] as string[] },
);

function describe(item: Training, text: Messages): string {
  if (item.kind === 'workout') {
    return [item.load !== undefined && `${item.load} TSS`,
      item.goal && text.goals[item.goal],
      item.zones.map((zone) => `Z${zone}`).join(' '), item.label].filter(Boolean).join(' · ');
  }
  const { offer, estimate, last } = item;
  const country = offer.tags.country;
  return [estimate.watts && `${estimate.watts} W`, country && (text.countries[country] ?? country),
    `${text.decimal(offer.distance / 1000)} km`, `↑ ${Math.round(offer.ascent)} m`,
    estimate.uphill !== undefined && `${text.grade} ${text.decimal(estimate.uphill)} %`,
    `${item.video} % ${text.video}`, item.offline ? text.offline : text.online,
    last ? `${text.ridden} ${last.date}` : last === null && text.fresh].filter(Boolean).join(' · ');
}

const PAGE = 30;

function SearchView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const [state, change] = useSearch(ctx);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [limit, setLimit] = useState(PAGE);
  const field = useRef<HTMLInputElement>(null);
  const matches = useRef<HTMLDivElement>(null);
  useEffect(() => field.current?.focus(), []);
  useBack(ctx);
  const live = useCatalogue(ctx);
  const kind = state.kinds.length === 1 ? state.kinds[0] : undefined;
  const firstPage = () => {
    setLimit(PAGE);
    if (matches.current) matches.current.scrollTop = 0;
  };
  const searchFor = (value: string) => {
    setQuery(value);
    firstPage();
  };
  const chooseKind = (next: ResultKind | undefined) => {
    change((s) => ({ ...s, kinds: next ? [next] : [] }));
    setFilters(filters.minutes ? { minutes: filters.minutes } : {});
    firstPage();
  };
  const reset = () => {
    chooseKind(undefined);
    setFilters({});
    setQuery('');
    field.current?.focus();
  };
  const results = findTraining([...live.routes, ...live.workouts], query, kind, filters);
  // Keep the alpha preview usable where there is no Scenic catalogue or workout library.
  const examples = Object.keys(filters).length || results.length ? [] :
    search(CATALOGUE, query, state.kinds).filter((entry) => entry.kind === 'route'
      ? !live.routes.some(({ offer }) => offer.kind !== 'world') : !live.workouts.length);
  const open = (result: Training | Result) => {
    const kept = query.trim();
    if (kept) change((s) => ({ ...s, recent: [kept, ...s.recent.filter((q) => q !== kept)].slice(0, 5) }));
    if ('screen' in result) ctx.navigate(result.screen);
    else if (result.kind === 'route') ctx.navigate('ride', { route: result.offer.id });
    else ctx.navigate('training', { provider: result.provider, workoutId: result.id });
  };
  const total = results.length + examples.length;
  return (
    <DialogContent className="se-page">
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>
      <DialogHeader data-dialog-wide="" title={text.title} intro={text.intro} />
      <input ref={field} type="search" className="se-field" aria-label={text.field}
        placeholder={text.placeholder} value={query} onChange={(event) => searchFor(event.target.value)} />
      <div className="se-layout">
        <div className="se-options">
          <div className="pv-row" role="group" aria-label={text.kinds}>
            {KINDS.map((each) => (
              <Toggle key={each} label={text.kindsPlural[each]} on={kind === each}
                onChange={(on) => chooseKind(on ? each : undefined)} />
            ))}
            <button type="button" className="pv-button pv-link se-reset" onClick={reset}>{text.reset}</button>
          </div>
          <SearchFilters text={text} kind={kind} filters={filters} change={(next) => {
            setFilters(next);
            firstPage();
          }} countries={live.countries} zones={live.zones} history={live.history} />
          {query.trim() === '' && state.recent.length > 0 ? (
            <div className="pv-row">
              <span className="pv-muted">{text.recent}</span>
              {state.recent.map((recent) => (
                <button key={recent} type="button" className="pv-chip" onClick={() => searchFor(recent)}>{recent}</button>
              ))}
            </div>
          ) : null}
        </div>
        <div ref={matches} className="se-matches">
          <div className="pv-row">
            <strong className="se-count" role="status">{total ? text.matches(total) : text.nothing}</strong>
            {kind !== 'workout' && <span className="pv-muted">{live.ftp ? text.estimated : text.fallback}</span>}
            {kind === 'route' && live.incomplete && <span className="pv-muted">{text.limited}</span>}
          </div>
          <div className="se-results" data-testid="search-results">
            {[...results.slice(0, limit), ...examples].map((item, index) => (
              <button key={'screen' in item ? item.name : item.kind === 'route' ? item.offer.id : JSON.stringify([item.provider, item.id])}
                type="button" className="pv-open" aria-label={item.name} aria-describedby={`se-details-${index}`} onClick={() => open(item)}>
                <span className="se-heading">
                  <strong>{item.name}</strong>
                  {'seconds' in item && item.seconds ? (
                    <span className="se-time">{item.kind === 'route' ? '≈ ' : ''}{Math.ceil(item.seconds / 60)} min</span>
                  ) : null}
                </span>
                <span className="pv-muted" id={`se-details-${index}`}>
                  {text.kindSingular[item.kind]} · {'detail' in item ? `${text.examples} · ${item.detail}` : describe(item, text)}
                </span>
              </button>
            ))}
          </div>
          {results.length > limit && <button type="button" className="pv-button" onClick={() => setLimit(limit + PAGE)}>{text.more}</button>}
        </div>
      </div>
    </DialogContent>
  );
}

export const SearchScreen = reactComponent((ctx) => <SearchView ctx={ctx} />);
function SearchActionView({ ctx }: { readonly ctx: UiContext }) {
  return <ActionButton ctx={ctx} screen="search" label={useMessages(ctx, messages).title} icon={SEARCH} />;
}

export const SearchAction = reactComponent((ctx) => <SearchActionView ctx={ctx} />);
