// SPDX-License-Identifier: AGPL-3.0-or-later

import { type RefObject, useRef } from 'react';
import { SelectionIcon as Icon } from './icons.tsx';

export function SearchField({
  field,
  results,
  resultSelector = 'button:not(:disabled)',
  nextControl,
  label,
  placeholder,
  clear,
  value,
  onChange,
}: {
  readonly resultSelector?: string;
  readonly results: RefObject<HTMLElement | null>;
  readonly nextControl?: RefObject<HTMLButtonElement | null>;
  readonly field?: RefObject<HTMLInputElement | null>;
  readonly label: string;
  readonly placeholder?: string;
  readonly clear: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const local = useRef<HTMLInputElement>(null);
  const input = field ?? local;
  return (
    <div className="br-search">
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        onKeyDown={(event) => {
          if (
            (event.key !== 'ArrowDown' && !(nextControl && event.key === 'Enter')) ||
            event.nativeEvent.isComposing ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
            return;
          const target =
            (value.trim() && results.current?.querySelector<HTMLButtonElement>(resultSelector)) ||
            nextControl?.current;
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button
          type="button"
          className="pv-icon pv-sm"
          aria-label={clear}
          title={clear}
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <Icon name="clear" />
        </button>
      )}
    </div>
  );
}
