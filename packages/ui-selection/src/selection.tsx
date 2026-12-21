// SPDX-License-Identifier: AGPL-3.0-or-later

import { Button, Chip } from '@ridrs/ui-preview';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { searchNames } from './catalogue.ts';
import { SelectionIcon as Icon } from './icons.tsx';
import { SearchField } from './search.tsx';

/** The texts a selection shows; a plugin's own messages carry them. */
export interface SelectionMessages {
  readonly locale: string;
  readonly clearSearch: string;
  readonly matches: (count: number) => string;
  readonly confirm: string;
  readonly selected: string;
  readonly filter: string;
  readonly all: string;
  readonly nothingMatches: string;
  readonly aiMark: string;
  readonly aiPictureShort: string;
  readonly selection: Readonly<
    Record<
      'route' | 'workout',
      { readonly title: string; readonly subtitle: string; readonly search: string }
    >
  >;
}

/** What a row shows beside its name. */
export interface ItemContent {
  readonly duration?: string;
  readonly facts: readonly string[];
  readonly preview?: ReactNode;
}

/** One thing to select. */
export interface SelectionItem {
  readonly key: string;
  readonly name: string;
  /** A picture of it as a URL; its icon stands there without one. */
  readonly image?: string | undefined;
  /** Whether AI made the picture (ADR 0133): a mark on it says so, explained below the list. */
  readonly generated?: boolean;
  /** Shown, but not to be selected, such as a route that is not on this device during a ride. */
  readonly disabled?: boolean;
  /** The filters it belongs to. An item without any (a free ride, no workout) is always offered. */
  readonly filters?: readonly string[];
  /** Its facts and preview, asked for once the row comes near the visible part of the list. */
  readonly content: () => ItemContent;
}

export interface SelectionFilter {
  readonly id: string;
  readonly label: string;
}

/** How far outside the visible part of the list a row gets its content, so it is there when it scrolls in. */
const NEAR = '300px';

/** Whether an element has come near the visible part; at once where that cannot be observed. */
export function useNear<T extends Element>() {
  const element = useRef<T>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !element.current) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      // The list clips its rows, so the margin only counts from the list itself.
      { root: element.current.closest('[data-search-scroll]'), rootMargin: `${NEAR} 0px` },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [near]);
  return { element, near };
}

function Row({
  item,
  icon,
  text,
  selected,
  onSelect,
  onConfirm,
}: {
  readonly item: SelectionItem;
  readonly text: SelectionMessages;
  readonly icon: 'route' | 'workout';
  readonly selected: boolean;
  readonly onSelect: (byKey: boolean) => void;
  readonly onConfirm: () => void;
}) {
  const { element, near } = useNear<HTMLLIElement>();
  const content = useMemo(() => (near ? item.content() : undefined), [near, item]);
  const facts = content?.facts ?? [];
  const [failedImage, setFailedImage] = useState<string>();
  const image = item.image !== failedImage ? item.image : undefined;
  const generated = image && item.generated;
  return (
    <li ref={element}>
      <button
        type="button"
        className="br-item"
        data-highlight="delegate"
        aria-pressed={selected}
        disabled={item.disabled}
        aria-label={item.name}
        aria-description={
          [
            ...(content?.duration ? [content.duration] : []),
            ...facts,
            ...(generated ? [text.aiPictureShort] : []),
          ].join(', ') || undefined
        }
        // Enter, the controller and assistive technology click without a pointer: detail is 0.
        onClick={(event) => onSelect(event.detail === 0)}
        onDoubleClick={onConfirm}
      >
        <span className="br-item-picture" aria-hidden="true">
          {image ? (
            <img
              key={image}
              src={image}
              onError={() => setFailedImage(image)}
              alt=""
              loading="lazy"
              decoding="async"
            />
          ) : (
            <Icon name={icon} />
          )}
          {generated ? (
            <span className="br-item-ai" data-generated>
              {text.aiMark}
            </span>
          ) : null}
        </span>
        <span className="br-item-text" aria-hidden="true">
          <span className="br-item-caption" title={item.name}>
            {item.name}
          </span>
          <span className="br-item-facts">
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
          </span>
        </span>
        <span className="br-item-preview" aria-hidden="true">
          {content?.preview}
        </span>
        {icon === 'workout' && (
          <span className="br-item-time" aria-hidden="true">
            {content?.duration}
          </span>
        )}
        <span className="br-item-mark" aria-hidden="true">
          {selected ? <Icon name="check" /> : null}
        </span>
      </button>
    </li>
  );
}

/**
 * Selecting a route or a workout: the dialog's content and footer while it is open. What is
 * selected here is only a draft, kept by this component alone; `onConfirm` hands it over. Enter on
 * a row selects it and moves on to Confirm, so Enter, Enter selects and confirms.
 */
export function SelectionView({
  kind,
  text,
  hint,
  items,
  filters,
  defaultFilter,
  committed,
  credits,
  cancelLabel,
  onCancel,
  onConfirm,
  adjust,
}: {
  readonly kind: 'route' | 'workout';
  readonly text: SelectionMessages;
  /** Why something must be selected anew, in place of the subtitle. */
  readonly hint: string | undefined;
  readonly items: readonly SelectionItem[];
  readonly filters: readonly SelectionFilter[];
  /** The filter that is on when the selection opens, where it is offered; All otherwise. */
  readonly defaultFilter?: string;
  /** The key of what is chosen now, where it still is on offer. */
  readonly committed: string | undefined;
  readonly credits: readonly string[];
  readonly cancelLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: (key: string) => void;
  /** What can be set for the selected item before Confirm takes it, beside Confirm (a workout's length). */
  readonly adjust?: (key: string) => ReactNode;
}) {
  const [draft, setDraft] = useState(committed);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(defaultFilter);
  const list = useRef<HTMLDivElement>(null);
  const firstPage = () => {
    if (list.current) list.current.scrollTop = 0;
  };
  const confirm = useRef<HTMLButtonElement>(null);
  const moveOn = useRef(false);
  // After the render that enables Confirm.
  useEffect(() => {
    if (!moveOn.current) return;
    moveOn.current = false;
    confirm.current?.focus();
  });

  const select = (key: string, byKey: boolean) => {
    // Nothing renders for what is selected already, so the focus moves on at once.
    if (byKey && key === draft) confirm.current?.focus();
    else moveOn.current = byKey;
    setDraft(key);
  };

  const selected = items.find(({ key }) => key === draft);
  // The filters follow the items: one that is not offered any more filters nothing.
  const active = filters.some(({ id }) => id === filter) ? filter : undefined;
  const shown = searchNames(
    items,
    query,
    (item) => !active || !item.filters || item.filters.includes(active),
  );
  const { title, subtitle, search } = text.selection[kind];

  return (
    <>
      <section className="br-select" aria-label={title} data-testid={`briefing-select-${kind}`}>
        <div className="br-select-head">
          <div>
            <div className="br-heading">
              <h2 className="br-select-title">{title}</h2>
              <span className="br-count" role="status">
                {text.matches(shown.length)}
              </span>
            </div>
            <p
              className="br-hint"
              data-warn={hint === undefined ? undefined : true}
              role={hint === undefined ? undefined : 'alert'}
            >
              {hint ?? subtitle}
            </p>
          </div>
          <SearchField
            results={list}
            label={search}
            clear={text.clearSearch}
            value={query}
            onChange={(value) => {
              setQuery(value);
              firstPage();
            }}
          />
          {filters.length > 0 ? (
            // biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons beside the search, not a form part; a fieldset brings a frame and a legend of its own.
            <div className="br-filters" role="group" aria-label={text.filter}>
              {[{ id: undefined, label: text.all }, ...filters].map(({ id, label }) => (
                <Chip
                  key={id ?? ''}
                  pressed={active === id}
                  onClick={() => {
                    setFilter(id);
                    firstPage();
                  }}
                >
                  {label}
                </Chip>
              ))}
            </div>
          ) : null}
        </div>
        <div ref={list} data-search-scroll="" className="br-list">
          <ul data-picker={kind} aria-label={title}>
            {shown.map((item) => (
              <Row
                key={item.key}
                item={item}
                icon={kind}
                text={text}
                selected={item.key === draft}
                onSelect={(byKey) => select(item.key, byKey)}
                onConfirm={() => onConfirm(item.key)}
              />
            ))}
          </ul>
          {shown.length === 0 ? (
            <p className="br-nothing" role="status">
              {text.nothingMatches}
            </p>
          ) : null}
          {credits.map((credit) => (
            <small key={credit} className="br-credit" data-credits>
              {credit}
            </small>
          ))}
        </div>
      </section>
      <footer className="br-footer pv-dialog-foot">
        <Button size="lg" onClick={onCancel}>
          <Icon name="chevron-left" />
          {cancelLabel}
        </Button>
        {/* What Confirm takes, also while a search or a filter hides its row. */}
        <p className="br-picked" title={selected?.name}>
          {selected ? (
            <>
              {text.selected} <strong>{selected.name}</strong>
            </>
          ) : null}
        </p>
        <div className="pv-dialog-foot-end">
          {selected && adjust ? adjust(selected.key) : null}
          <Button
            ref={confirm}
            variant="primary"
            size="lg"
            disabled={!selected}
            onClick={() => selected && onConfirm(selected.key)}
          >
            <Icon name="check" />
            {text.confirm}
          </Button>
        </div>
      </footer>
    </>
  );
}
