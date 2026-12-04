// SPDX-License-Identifier: AGPL-3.0-or-later

import { zoneEndRange } from '@ridrs/workout';
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';

/**
 * The visible stretch of a scale: proportional to the values, from 0 W for power, for heart rate
 * from a little under the end of zone 1 (below it lies only the first zone), up to room for the
 * open last zone.
 */
export function scaleDomain(ends: readonly number[], fromZero: boolean): { readonly low: number; readonly high: number } {
  const first = ends[0] ?? 0;
  const last = ends.at(-1) ?? first;
  const low = fromZero ? 0 : Math.max(0, Math.floor((first * 0.82) / 5) * 5);
  const span = Math.max(last - low, 1);
  const high = Math.ceil((last + Math.max(span * 0.2, 10)) / 5) * 5;
  return { low, high };
}

/**
 * Where the fields of each transition go, left edges in px (ADR 0142): each centred under its
 * handle at `xs`, as close to it as the others allow, `card` wide and `gap` apart, inside `width`.
 * Undefined when they do not fit side by side: then they wrap in a grid.
 */
export function placeBounds(
  xs: readonly number[],
  width: number,
  card: number,
  gap: number,
): number[] | undefined {
  if (xs.length === 0 || width <= 0 || xs.length * card + (xs.length - 1) * gap > width) return undefined;
  const step = card + gap;
  // Runs of fields that would overlap move as one, centred on their handles, and stay inside.
  const runs: { first: number; count: number; left: number }[] = [];
  const place = (run: { first: number; count: number; left: number }) => {
    const wanted = xs.slice(run.first, run.first + run.count).reduce((sum, x, k) => sum + x - k * step, 0) / run.count;
    run.left = Math.min(Math.max(wanted - card / 2, 0), width - (run.count * step - gap));
  };
  xs.forEach((_, index) => {
    const run = { first: index, count: 1, left: 0 };
    place(run);
    runs.push(run);
    for (let last = runs.at(-1), before = runs.at(-2); last && before && before.left + before.count * step > last.left; last = runs.at(-1), before = runs.at(-2)) {
      before.count += last.count;
      runs.pop();
      place(before);
    }
  });
  return runs.flatMap((run) => Array.from({ length: run.count }, (_, k) => run.left + k * step));
}

/** The fields under the handles: width and gap in px, the height of the links to the handles. */
const CARD = 76;
const GAP = 6;
const LINK = 16;
/** The track's inset from the scale's edges (its margin), in px. */
const TRACK_INSET = 10;

/** Where a value lies on the scale, 0–100 %. */
const at = (value: number, low: number, high: number) =>
  Math.min(100, Math.max(0, ((value - low) / (high - low)) * 100));

export interface ScaleZone {
  readonly label: string;
  readonly color: string;
}

/**
 * The zones on one horizontal scale (ADR 0142): each zone as wide as its range of watts or bpm,
 * the last one open. Read only, or with a handle on every transition: a handle sets where the zone
 * below it ends, never the width of a zone, and stays between its neighbours. Handles move with a
 * pointer or a finger (pointer capture), with the arrow keys (Page Up/Down by ten, Home/End to
 * the neighbours), and with the field beneath each one.
 */
export function ZoneScale({
  zones,
  ends,
  unit,
  fromZero,
  name,
  disabled = false,
  hint,
  boundLabel,
  onEnd,
  share,
  fields = true,
  active,
  testId,
}: {
  readonly zones: readonly ScaleZone[];
  /** The last whole value of each zone but the open last one. */
  readonly ends: readonly number[];
  readonly unit: string;
  readonly fromZero: boolean;
  /** The scale's accessible name. */
  readonly name: string;
  readonly disabled?: boolean;
  /** The share of the reference beside a transition, for orientation. */
  readonly hint?: (end: number, index: number) => string | undefined;
  /** The accessible name of the field and handle of transition `index` (zone index + 1 ends). */
  readonly boundLabel?: (index: number) => string;
  /** Without it the scale is read only. */
  readonly onEnd?: (index: number, end: number) => void;
  /**
   * The share of the reference at each transition as a field beside the value (ADR 0142): what it
   * is, its name, and what a typed share does. Without it the share is shown as a hint only.
   */
  readonly share?: {
    readonly unit: string;
    readonly of: (index: number) => number | undefined;
    readonly label: (index: number) => string;
    readonly onShare: (index: number, percent: number) => void;
  };
  /** Whether the value of each transition is shown under its handle; a table beside it may show them instead. */
  readonly fields?: boolean;
  /** The zone to mark, 0-based (the row the rider is at in a table beside it). */
  readonly active?: number | undefined;
  readonly testId?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // The scale's width, for the fields under the handles; 0 until measured (and in a headless DOM).
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = root.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);
  // The stretch stays as it was while a handle is dragged, so the scale does not move under it.
  const [frozen, setFrozen] = useState<{ low: number; high: number }>();
  // The handle being dragged; its pointer is captured, so the drag goes on outside the track.
  const dragging = useRef<number>(undefined);
  const domain = frozen ?? scaleDomain(ends, fromZero);
  const editable = onEnd !== undefined && !disabled;
  const starts = [domain.low, ...ends.map((end) => end + 1)];

  const valueAt = (clientX: number): number | undefined => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return undefined;
    const share = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    // The handle sits between a zone's last value and the next one's first: half a unit above the end.
    return Math.round(domain.low + share * (domain.high - domain.low) - 0.5);
  };

  const move = (index: number, end: number) => {
    const { min, max } = zoneEndRange(ends, index);
    const kept = Math.min(Math.max(end, min), max);
    if (kept !== ends[index]) onEnd?.(index, kept);
  };

  const onKey = (index: number) => (event: KeyboardEvent<HTMLDivElement>) => {
    const end = ends[index] ?? 0;
    const { min, max } = zoneEndRange(ends, index);
    const steps: Record<string, number | undefined> = {
      ArrowLeft: end - 1,
      ArrowDown: end - 1,
      ArrowRight: end + 1,
      ArrowUp: end + 1,
      PageDown: end - 10,
      PageUp: end + 10,
      Home: min,
      End: Number.isFinite(max) ? max : undefined,
    };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    move(index, next);
  };

  const onPointerDown = (index: number) => (event: PointerEvent<HTMLDivElement>) => {
    if (!editable) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.currentTarget.focus();
    dragging.current = index;
    setFrozen(domain);
  };
  const onPointerMove = (index: number) => (event: PointerEvent<HTMLDivElement>) => {
    if (dragging.current !== index) return;
    const value = valueAt(event.clientX);
    if (value !== undefined) move(index, value);
  };
  const release = () => {
    dragging.current = undefined;
    setFrozen(undefined);
  };

  // A handle's place in px: the track is inset by TRACK_INSET on both sides.
  const xOf = (end: number) => TRACK_INSET + (at(end + 0.5, domain.low, domain.high) / 100) * (width - 2 * TRACK_INSET);
  const lefts = placeBounds(ends.map(xOf), width, CARD, GAP);
  return (
    <div ref={root} className="zs" data-testid={testId} data-editable={editable ? '' : undefined} data-fields={fields ? '' : undefined}>
      <div className="zs-track" ref={track} role="group" aria-label={name}>
        {zones.map((zone, index) => {
          const left = at(starts[index] ?? domain.low, domain.low, domain.high);
          const end = ends[index];
          const right = end === undefined ? 100 : at(end + 1, domain.low, domain.high);
          const style = { left: `${left}%`, width: `${Math.max(right - left, 0)}%`, '--zone-color': zone.color } as CSSProperties;
          return (
            <span
              // Zones are positions on the scale, not items with an identity of their own.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              className="zs-zone"
              data-open={end === undefined ? '' : undefined}
              data-active={active === index ? '' : undefined}
              style={style}
              data-testid={testId ? `${testId}-zone-${index + 1}` : undefined}
            >
              <span className="zs-zone-label">{zone.label}</span>
            </span>
          );
        })}
        {ends.map((end, index) => {
          const { min, max } = zoneEndRange(ends, index);
          const label = boundLabel?.(index) ?? `${zones[index]?.label} / ${zones[index + 1]?.label}`;
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              className="zs-handle"
              data-end={end}
              style={{ left: `${at(end + 0.5, domain.low, domain.high)}%` }}
              role={editable ? 'slider' : undefined}
              tabIndex={editable ? 0 : undefined}
              aria-label={editable ? label : undefined}
              aria-valuemin={editable ? min : undefined}
              aria-valuemax={editable && Number.isFinite(max) ? max : undefined}
              aria-valuenow={editable ? end : undefined}
              aria-valuetext={editable ? `${end} ${unit}` : undefined}
              aria-hidden={editable ? undefined : true}
              onKeyDown={editable ? onKey(index) : undefined}
              onPointerDown={onPointerDown(index)}
              onPointerMove={onPointerMove(index)}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
            >
              <span className="zs-grip" />
            </div>
          );
        })}
      </div>
      {fields ? (
      <div
        className="zs-bounds"
        data-placed={lefts ? '' : undefined}
        style={{ '--zs-count': Math.max(ends.length, 1), '--zs-card': `${CARD}px` } as CSSProperties}
      >
        {lefts ? (
          <svg className="zs-links" width={width} height={LINK} aria-hidden="true">
            {ends.map((end, index) => (
              <path
                // biome-ignore lint/suspicious/noArrayIndexKey: see above
                key={index}
                d={`M ${xOf(end).toFixed(1)} 0 C ${xOf(end).toFixed(1)} ${LINK / 2} ${((lefts[index] ?? 0) + CARD / 2).toFixed(1)} ${LINK / 2} ${((lefts[index] ?? 0) + CARD / 2).toFixed(1)} ${LINK}`}
              />
            ))}
          </svg>
        ) : null}
        {ends.map((end, index) => (
          <BoundField
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            left={lefts?.[index]}
            between={`${zones[index]?.label ?? ''} / ${zones[index + 1]?.label ?? ''}`}
            end={end}
            range={zoneEndRange(ends, index)}
            unit={unit}
            hint={hint?.(end, index)}
            label={boundLabel?.(index) ?? ''}
            editable={editable}
            testId={testId ? `${testId}-bound-${index + 1}` : undefined}
            onCommit={(value) => move(index, value)}
            share={
              editable && share
                ? {
                    value: share.of(index),
                    unit: share.unit,
                    label: share.label(index),
                    onCommit: (percent) => share.onShare(index, percent),
                  }
                : undefined
            }
          />
        ))}
      </div>
      ) : null}
    </div>
  );
}

/**
 * The value of one transition, under its handle: a field that follows the handle, and a typed value
 * that moves it once it lies between the neighbours (else when the field is left, held there).
 */
function BoundField({
  between,
  end,
  range,
  unit,
  hint,
  label,
  editable,
  testId,
  onCommit,
  share,
  left,
}: {
  readonly left?: number | undefined;
  readonly between: string;
  readonly end: number;
  readonly range: { readonly min: number; readonly max: number };
  readonly unit: string;
  readonly hint: string | undefined;
  readonly label: string;
  readonly editable: boolean;
  readonly testId: string | undefined;
  readonly onCommit: (value: number) => void;
  readonly share?:
    | {
        readonly value: number | undefined;
        readonly unit: string;
        readonly label: string;
        readonly onCommit: (percent: number) => void;
      }
    | undefined;
}) {
  return (
    <div className="zs-bound" data-testid={testId} style={left === undefined ? undefined : { left }}>
      <span className="zs-between">{between}</span>
      {editable ? (
        <EndField end={end} range={range} unit={unit} label={label} onCommit={onCommit} />
      ) : (
        <span className="zs-value">
          {end} <span className="zs-unit">{unit}</span>
        </span>
      )}
      {share ? (
        // Under its handle the card is narrow: the reference (FTP, LTHR) is in the field's name and title.
        <ShareField {...share} unit={left === undefined ? share.unit : '%'} title={share.unit} />
      ) : hint ? (
        <span className="zs-hint">{hint}</span>
      ) : null}
    </div>
  );
}

/**
 * Where a zone ends, typed in watts or bpm (ADR 0142): a value between the neighbours moves the
 * handle while typing; on leaving the field or with Enter, any value is held next to its neighbour.
 */
export function EndField({
  end,
  range,
  unit,
  label,
  disabled = false,
  onCommit,
}: {
  readonly end: number;
  readonly range: { readonly min: number; readonly max: number };
  readonly unit: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onCommit: (value: number) => void;
}) {
  // What is typed, only while the field has the focus; otherwise the field shows the end.
  const [text, setText] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  if (text !== undefined && field.current && field.current !== field.current.ownerDocument.activeElement) {
    setText(undefined);
  }
  const parse = (value: string) => {
    const number = Number(value);
    return value.trim() !== '' && Number.isFinite(number) ? Math.round(number) : undefined;
  };
  const follow = (value: string) => {
    const number = parse(value);
    if (number !== undefined && number >= range.min && number <= range.max) onCommit(number);
  };
  const commit = (value: string) => {
    const number = parse(value);
    if (number !== undefined) onCommit(number);
    setText(undefined);
  };
  return (
    <span className="zs-field-wrap">
      <input
        ref={field}
        className="zs-field"
        type="number"
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        value={text ?? String(end)}
        onChange={(event) => {
          setText(event.target.value);
          follow(event.target.value);
        }}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit(event.currentTarget.value);
        }}
      />
      <span className="zs-unit">{unit}</span>
    </span>
  );
}

/**
 * The share of the reference at a transition, typed in % (ADR 0142): applied when the field is left
 * or Enter is pressed, never while typing, since a half-typed share would throw the zone far off.
 */
export function ShareField({
  value,
  unit,
  title,
  label,
  disabled = false,
  onCommit,
}: {
  readonly value: number | undefined;
  readonly unit: string;
  readonly title?: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onCommit: (percent: number) => void;
}) {
  const [text, setText] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  if (text !== undefined && field.current && field.current !== field.current.ownerDocument.activeElement) {
    setText(undefined);
  }
  const shown = value === undefined ? '' : String(Math.round(value * 10) / 10);
  const commit = (typed: string) => {
    const number = Number(typed.replace(',', '.'));
    if (typed.trim() !== '' && Number.isFinite(number) && number > 0) onCommit(number);
    setText(undefined);
  };
  return (
    <span className="zs-field-wrap zs-share">
      <input
        ref={field}
        className="zs-field zs-share-field"
        title={title}
        type="text"
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={text ?? shown}
        onChange={(event) => setText(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit(event.currentTarget.value);
        }}
      />
      <span className="zs-unit">{unit}</span>
    </span>
  );
}

export const ZONE_SCALE_CSS = `
.zs { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.zs-track { position: relative; height: 34px; margin: 0 10px; border-radius: 6px;
  background: rgb(6 10 18 / .6); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .12); touch-action: none; }
.zs-zone { position: absolute; top: 0; bottom: 0; display: grid; place-items: center; overflow: hidden;
  background: color-mix(in srgb, var(--zone-color) 78%, #050810);
  box-shadow: inset -1px 0 0 rgb(5 8 16 / .65); transition: left 80ms ease-out, width 80ms ease-out; }
.zs-zone:first-child { border-radius: 6px 0 0 6px; }
.zs-zone[data-active] { z-index: 1; background: var(--zone-color);
  box-shadow: inset 0 0 0 2px rgb(255 255 255 / .85), 0 0 16px color-mix(in srgb, var(--zone-color) 55%, transparent); }
.zs-zone[data-open] { border-radius: 0 6px 6px 0;
  -webkit-mask: linear-gradient(to right, #000 55%, transparent); mask: linear-gradient(to right, #000 55%, transparent); }
.zs-zone-label { font: 700 11px var(--ridrs-font-mono); color: rgb(5 8 16 / .82); letter-spacing: .02em;
  white-space: nowrap; }
.zs-handle { position: absolute; top: -7px; bottom: -7px; width: 26px; margin-left: -13px; display: grid;
  place-items: center; touch-action: none; transition: left 80ms ease-out; }
.zs[data-editable] .zs-handle { cursor: ew-resize; }
.zs-grip { width: 6px; height: 100%; border-radius: 3px; background: #eef3fb;
  box-shadow: 0 0 0 2px rgb(5 8 16 / .85), 0 2px 8px rgb(0 0 0 / .5); transition: transform 90ms ease-out, background 90ms; }
.zs:not([data-editable]) .zs-grip { width: 2px; background: rgb(5 8 16 / .7); box-shadow: none; }
.zs[data-editable] .zs-handle:hover .zs-grip { background: var(--ridrs-accent); }
.zs-handle:focus-visible { outline: none; }
.zs-handle:focus-visible .zs-grip, .zs-handle:active .zs-grip { background: var(--ridrs-accent); transform: scaleX(1.3);
  box-shadow: 0 0 0 2px rgb(5 8 16 / .85), 0 0 14px rgb(204 255 0 / .6); }
.zs-bounds[data-placed] { position: relative; display: block; height: calc(${LINK}px + var(--zs-bound-height, 86px)); }
.zs-bounds[data-placed] .zs-bound { position: absolute; top: ${LINK}px; width: var(--zs-card); padding: 6px 6px 7px; gap: 3px; }
.zs-bounds[data-placed] .zs-between { font-size: 10px; letter-spacing: .03em; }
.zs-bounds[data-placed] .zs-field { min-height: 26px; padding: 1px 4px; font-size: 13.5px; }
.zs-bounds[data-placed] .zs-share-field { min-height: 22px; font-size: 11.5px; }
.zs-bounds[data-placed] .zs-field-wrap { gap: 2px; }
.zs-bounds[data-placed] .zs-unit { font-size: 9.5px; }
.zs-links { position: absolute; top: 0; left: 0; overflow: visible; pointer-events: none; }
.zs-links path { fill: none; stroke: rgb(150 180 230 / .35); stroke-width: 1; }
.zs-bounds { display: grid; grid-template-columns: repeat(var(--zs-count), minmax(0, 1fr)); gap: 8px; }
@container me-page (max-width: 620px) { .zs-bounds { grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); } }
.zs-bound { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; padding: 8px 9px;
  border-radius: var(--ridrs-radius-sm); background: rgb(6 10 18 / .4); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .1); }
.zs-between { font: 600 11px var(--ridrs-font-mono); color: var(--ridrs-text-muted); letter-spacing: .06em; white-space: nowrap; }
.zs-field-wrap { display: inline-flex; align-items: baseline; gap: 4px; width: 100%; }
.zs-field { width: 100%; min-width: 0; min-height: 30px; padding: 2px 6px; margin: 0; border: 0;
  border-radius: 5px; background: rgb(7 11 20 / .7); box-shadow: inset 0 0 0 1px rgb(150 180 230 / .18);
  color: var(--ridrs-text); font: 600 15px var(--ridrs-font-mono); font-variant-numeric: tabular-nums;
  appearance: textfield; -moz-appearance: textfield; }
.zs-field::-webkit-inner-spin-button, .zs-field::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.zs-field:focus { outline: none; box-shadow: inset 0 0 0 1px var(--ridrs-accent); }
.zs-value { font: 600 15px var(--ridrs-font-mono); color: var(--ridrs-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.zs-unit { font: 500 11px var(--ridrs-font-mono); color: var(--ridrs-text-muted); }
.zs-hint { font: 500 11px var(--ridrs-font-mono); color: var(--ridrs-info); white-space: nowrap; }
.zs-share { align-items: center; }
.zs-share-field { min-height: 24px; padding: 1px 6px; font: 600 12px var(--ridrs-font-mono); color: var(--ridrs-info);
  background: rgb(0 240 255 / .05); box-shadow: inset 0 0 0 1px rgb(0 240 255 / .18); }
.zs-share-field:focus { box-shadow: inset 0 0 0 1px var(--ridrs-info); }
.zs-share .zs-unit { white-space: nowrap; }
`;
