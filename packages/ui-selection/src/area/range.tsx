// SPDX-License-Identifier: AGPL-3.0-or-later

import { type KeyboardEvent, type PointerEvent, useRef } from 'react';
import type { Messages } from './i18n/index.ts';
import type { Bounds } from './training.ts';

type End = 'from' | 'to';

interface Props {
  readonly text: Messages;
  readonly title: string;
  readonly unit: string;
  readonly step: number;
  readonly interval: number;
  readonly longInterval?: number;
  readonly value: Bounds | undefined;
  readonly change: (next: Bounds | undefined) => void;
}

export function rangeLabel(value: Bounds, unit: string) {
  const { from, to } = value;
  if (to === undefined) return `≥ ${from} ${unit}`;
  if (!from) return `≤ ${to} ${unit}`;
  return `${from} – ${to} ${unit}`;
}

/** Give the first two hours more room, with the longer rides still selectable up to six hours. */
export function SearchRange({
  text,
  title,
  unit,
  step,
  interval,
  longInterval = interval,
  value,
  change,
}: Props) {
  const split = 4 * interval;
  const end = split + 2 * longInterval + step;
  const divisions = (n: number) => (n <= split ? n / interval : 4 + (n - split) / longInterval);
  const units = (n: number) => (n <= 4 ? n * interval : split + (n - 4) * longInterval);
  const from = value?.from ?? 0;
  const to = value?.to ?? end;
  const position = (n: number) => `${(100 * divisions(n)) / divisions(end)}%`;
  const dragging = useRef<{ side: End; offset: number; coincident: boolean } | undefined>(
    undefined,
  );
  const label = value ? rangeLabel(value, unit) : `0 – ∞ ${unit}`;

  function move(side: End, next: number) {
    const low = side === 'from' ? Math.max(0, Math.min(next, to, end - step)) : from;
    const high = side === 'to' ? Math.min(end, Math.max(next, from)) : to;
    change(
      low || high < end
        ? { ...(low && { from: low }), ...(high < end && { to: high }) }
        : undefined,
    );
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    const track = event.currentTarget;
    if (event.type !== 'pointerdown' && !track.hasPointerCapture(event.pointerId)) return;
    const bounds = track.getBoundingClientRect();
    const raw = ((event.clientX - bounds.left) * divisions(end)) / bounds.width;
    if (event.type === 'pointerdown') {
      if (!event.isPrimary || event.button !== 0) return;
      track.setPointerCapture(event.pointerId);
      event.preventDefault();
      const side = raw < (divisions(from) + divisions(to)) / 2 ? 'from' : 'to';
      const offset = raw - divisions(side === 'from' ? from : to);
      // Grabbing the edge of a handle must not change its value. Tapping the rail moves it.
      dragging.current = {
        side,
        coincident: from === to,
        offset: (Math.abs(offset) * bounds.width) / divisions(end) <= 8 ? offset : 0,
      };
      track.querySelector<HTMLInputElement>(`[data-end="${side}"]`)?.focus({ preventScroll: true });
    }
    if (dragging.current) {
      const drag = dragging.current;
      const next = Math.round(units(raw - drag.offset) / step) * step;
      if (drag.coincident && next !== from) {
        drag.side = next < from ? 'from' : 'to';
        drag.coincident = false;
        track
          .querySelector<HTMLInputElement>(`[data-end="${drag.side}"]`)
          ?.focus({ preventScroll: true });
      }
      move(drag.side, next);
    }
  }

  function key(event: KeyboardEvent<HTMLInputElement>, side: End, current: number) {
    const input = event.currentTarget;
    // The shell leaves every arrow to range inputs. Give controllers a way to leave each handle.
    if (['Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const controls = Array.from(
        input.closest('.se-options')?.querySelectorAll<HTMLElement>('button, input') ?? [],
      ).filter((node) => !node.matches(':disabled') && getComputedStyle(node).display !== 'none');
      const index = controls.indexOf(input) + (event.key === 'ArrowUp' ? -1 : 1);
      const target =
        index < 0
          ? input
              .closest('.se-page')
              ?.querySelector<HTMLButtonElement>('.se-toolbar [aria-expanded]')
          : controls[index];
      target?.focus();
      return;
    }
    const jump: Record<string, number> = {
      Home: 0,
      End: end,
      PageUp: units(Math.floor(divisions(current)) + 1),
      PageDown: units(Math.ceil(divisions(current)) - 1),
      ArrowLeft: current - step,
      ArrowRight: current + step,
    };
    const next = jump[event.key];
    if (next === undefined) return;
    event.preventDefault();
    move(side, next);
  }

  function handle(side: End, n: number) {
    return (
      <input
        type="range"
        tabIndex={0}
        data-end={side}
        aria-label={`${title} ${text[side]}`}
        min={0}
        max={end}
        step={step}
        value={n}
        aria-valuetext={n === end ? text.unlimited : `${n} ${unit}`}
        aria-valuemin={side === 'from' ? 0 : from}
        aria-valuemax={side === 'to' ? end : Math.min(to, end - step)}
        style={{ left: position(n) }}
        onKeyDown={(event) => key(event, side, n)}
        onChange={(event) => move(side, Number(event.currentTarget.value))}
      />
    );
  }

  return (
    <fieldset className="se-range" aria-label={title} data-active={!!value}>
      <div className="se-reading">
        <strong>{title}</strong>
        <span>{label}</span>
      </div>
      <div
        className="se-track"
        onPointerDown={point}
        onPointerMove={point}
        onLostPointerCapture={() => {
          dragging.current = undefined;
        }}
      >
        <span
          className="se-fill"
          style={{ left: position(from), right: `calc(100% - ${position(to)})` }}
        />
        {handle('from', from)}
        {handle('to', to)}
        <div className="se-ticks" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} style={{ left: position(units(i)) }}>
              {units(i)}
            </span>
          ))}
          <span style={{ left: '100%' }}>∞</span>
        </div>
      </div>
    </fieldset>
  );
}
