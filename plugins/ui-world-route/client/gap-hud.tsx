// SPDX-License-Identifier: AGPL-3.0-or-later
import type { UiContext } from '@ridrs/ui-sdk';
import { RIDE_SKIP_STYLE } from '@ridrs/ui-selection/turns';
import { type ReactNode, useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';

export interface VideoGap {
  metres: number;
  end: number;
  following: boolean;
  skip?: () => void;
}

type Controls = { text: Messages; onBack: UiContext['onBack'] };

const COMPACT_SKIP = {
  ...RIDE_SKIP_STYLE,
  height: 44,
  padding: '0 14px',
  font: '600 14px var(--ridrs-font-text)',
} as const;

const GLASS = {
  color: 'var(--ridrs-text)',
  borderRadius: 'var(--ridrs-radius-lg)',
  background: 'var(--ridrs-card)',
  boxShadow: 'var(--ridrs-edge), var(--ridrs-shadow)',
} as const;

// Keep the action in the same HUD row as turns. Leave the right-hand ride controls free.
const GAP_CSS = `
/* The movie frame is painted before React can unmount the previous controls. */
[data-showing="video"] > .rw-countdown,
[data-showing="video"] > .rw-actions [data-gap-skip] { display: none; }
.rw-actions {
  position: absolute; left: 16px; bottom: 16px; display: flex; flex-wrap: wrap;
  max-width: calc(100% - 16px - var(--ridrs-ride-controls-right, 0px));
  align-items: center; gap: var(--ridrs-gap-sm);
}
.rw-actions .vw-turns { position: relative; left: auto; bottom: auto; max-width: 100%; }
.rw-actions:has(.vw-turns):not(:has([data-gap-skip])) { bottom: 22px; }
.rw-actions [data-gap-skip] { max-width: 100%; }
@media (max-width: 600px) {
  .rw-actions:has([data-gap-skip]) { bottom: 88px; max-width: calc(100% - 32px); }
}
`;

/** The countdown never takes focus. Only a deliberate press opens the FIT warning. */
export function GapHud({
  gap,
  running,
  onBack,
  text,
  children,
}: Controls & {
  gap?: VideoGap;
  running: boolean;
  children?: ReactNode;
}) {
  const active = running ? gap : undefined;
  if (!active && !children) return null;
  return (
    <>
      {active ? (
        <div
          className="rw-countdown"
          data-ride-message="center"
          data-testid="gap-countdown"
          style={{
            ...GLASS,
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            padding: '12px 28px',
            textAlign: 'center',
            width: 'max-content',
            maxWidth: '85%',
            boxSizing: 'border-box',
            fontFamily: 'var(--ridrs-font-display)',
            fontStyle: 'italic',
            fontWeight: 600,
            fontSize: 'clamp(18px, min(2.4vw, 4vh), var(--ridrs-size-hero))',
            lineHeight: 1.25,
            letterSpacing: '.04em',
            textTransform: 'uppercase',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {active.following ? text.unfilmed(active.metres) : text.noFilm}
        </div>
      ) : null}
      <style>{GAP_CSS}</style>
      <div className="rw-actions">
        {active?.skip ? (
          <SkipChoice key={active.end} text={text} onBack={onBack} skip={active.skip} />
        ) : null}
        {children}
      </div>
    </>
  );
}

function SkipChoice({ skip, text, onBack }: Controls & { skip: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const warning = useId();
  const cancel = useCallback(() => {
    returnFocus.current = true;
    setConfirm(false);
  }, []);
  useLayoutEffect(() => {
    if (confirm) {
      stay.current?.focus();
      return onBack(cancel);
    }
    if (returnFocus.current) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [confirm, onBack, cancel]);
  if (!confirm) {
    return (
      <div data-ride-controls="bottom-left" data-gap-skip="">
        <button
          type="button"
          ref={trigger}
          style={COMPACT_SKIP}
          data-testid="skip-gap"
          onClick={() => setConfirm(true)}
        >
          {text.skip}
        </button>
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label={text.skip}
      aria-describedby={warning}
      data-gap-skip=""
      data-ride-controls="bottom-left"
      data-expanded="true"
      data-testid="confirm-gap-skip"
      style={{
        ...GLASS,
        padding: 12,
        width: 320,
        boxSizing: 'border-box',
        font: '500 14px/1.35 var(--ridrs-font-text)',
      }}
    >
      <p id={warning} style={{ margin: '0 0 12px' }}>
        {text.skipWarning}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          ref={stay}
          type="button"
          onClick={cancel}
          aria-describedby={warning}
          style={{
            ...COMPACT_SKIP,
            color: 'var(--ridrs-on-accent)',
            background: 'var(--ridrs-accent)',
          }}
        >
          {text.keepRiding}
        </button>
        <button
          type="button"
          style={COMPACT_SKIP}
          onClick={() => {
            setConfirm(false);
            skip();
          }}
        >
          {text.confirmSkip}
        </button>
      </div>
    </div>
  );
}
