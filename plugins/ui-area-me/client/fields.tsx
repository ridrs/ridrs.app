// SPDX-License-Identifier: AGPL-3.0-or-later

import { type KeyboardEvent, useRef, useState } from 'react';

/**
 * The plain fields of Me's editor (ADR 0142): a number typed into a text field with its unit beside
 * it, no spinners, no special controls. Arrow Up and Down step a field (Page Up and Down by ten
 * steps), as a number field does; what is typed is held while the field has the focus.
 */

/** What is typed, held only while the field has the focus; else the field shows its value. */
function useTyped() {
  const [text, setText] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  if (
    text !== undefined &&
    field.current &&
    field.current !== field.current.ownerDocument.activeElement
  ) {
    setText(undefined);
  }
  return { text, setText, field };
}

const parse = (value: string): number | undefined => {
  const number = Number(value.replace(',', '.'));
  return value.trim() !== '' && Number.isFinite(number) ? number : undefined;
};

/** The steps of a key: ±1, ±10 with Page Up and Down, none for other keys. */
function stepsOf(event: KeyboardEvent): number {
  switch (event.key) {
    case 'ArrowUp':
      return 1;
    case 'ArrowDown':
      return -1;
    case 'PageUp':
      return 10;
    case 'PageDown':
      return -10;
    default:
      return 0;
  }
}

/**
 * A value of the profile (FTP, weight, LTHR, maximum heart rate). A step of an unset value starts at
 * `first`, a place on the scale, never an estimate. A typed value within `min`–`max` is taken at
 * once; on leaving the field it is held within them.
 */
export function NumberField({
  value,
  unit,
  label,
  step,
  first,
  min,
  max,
  decimals = 0,
  disabled = false,
  testId,
  onChange,
}: {
  readonly value: number | undefined;
  readonly unit: string;
  readonly label: string;
  readonly step: number;
  readonly first: number;
  readonly min: number;
  readonly max: number;
  readonly decimals?: number;
  readonly disabled?: boolean;
  readonly testId: string;
  readonly onChange: (value: number) => void;
}) {
  const { text, setText, field } = useTyped();
  const round = (number: number) => Math.round(number * 10 ** decimals) / 10 ** decimals;
  const hold = (number: number) => Math.min(max, Math.max(min, round(number)));
  const shown = value === undefined ? '' : value.toFixed(decimals);
  return (
    <span className="me-num" data-disabled={disabled ? '' : undefined}>
      <input
        ref={field}
        className="me-num-field"
        type="text"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        aria-label={label}
        placeholder="–"
        disabled={disabled}
        data-testid={testId}
        data-unit={unit}
        value={text ?? shown}
        onChange={(event) => {
          setText(event.target.value);
          const number = parse(event.target.value);
          if (number !== undefined && number >= min && number <= max) onChange(round(number));
        }}
        onBlur={(event) => {
          const number = parse(event.target.value);
          if (number !== undefined) onChange(hold(number));
          setText(undefined);
        }}
        onKeyDown={(event) => {
          const steps = stepsOf(event);
          if (event.key === 'Enter') {
            const number = parse(event.currentTarget.value);
            if (number !== undefined) onChange(hold(number));
            setText(undefined);
          } else if (steps !== 0) {
            event.preventDefault();
            setText(undefined);
            onChange(hold((value ?? first) + steps * step));
          }
        }}
      />
      <span className="me-num-unit">{unit}</span>
    </span>
  );
}

/**
 * Where a zone ends, in whole watts or bpm. While typing, only a value between the neighbours
 * (`range`) is taken; on leaving the field any value is taken, and the zone logic holds it next to
 * its neighbour. Arrow keys step it within the range.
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
  const { text, setText, field } = useTyped();
  const whole = (value: string) => {
    const number = parse(value);
    return number === undefined ? undefined : Math.round(number);
  };
  const commit = (value: string) => {
    const number = whole(value);
    if (number !== undefined) onCommit(number);
    setText(undefined);
  };
  return (
    <span className="me-num me-num-small">
      <input
        ref={field}
        className="me-num-field"
        type="text"
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        value={text ?? String(end)}
        onChange={(event) => {
          setText(event.target.value);
          const number = whole(event.target.value);
          if (number !== undefined && number >= range.min && number <= range.max) onCommit(number);
        }}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          const steps = stepsOf(event);
          if (event.key === 'Enter') commit(event.currentTarget.value);
          else if (steps !== 0) {
            event.preventDefault();
            setText(undefined);
            onCommit(Math.min(range.max, Math.max(range.min, end + steps)));
          }
        }}
      />
      <span className="me-num-unit">{unit}</span>
    </span>
  );
}

/**
 * The share of the reference where a zone ends, typed in %: applied when the field is left or Enter
 * is pressed, never while typing, since a half-typed share would throw the zone far off.
 */
export function ShareField({
  value,
  label,
  disabled = false,
  onCommit,
}: {
  readonly value: number | undefined;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onCommit: (percent: number) => void;
}) {
  const { text, setText, field } = useTyped();
  const shown = value === undefined ? '' : String(Math.round(value * 10) / 10);
  const commit = (typed: string) => {
    const number = parse(typed);
    if (number !== undefined && number > 0) onCommit(number);
    setText(undefined);
  };
  return (
    <span className="me-num me-num-small me-num-share">
      <input
        ref={field}
        className="me-num-field"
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
      <span className="me-num-unit">%</span>
    </span>
  );
}
