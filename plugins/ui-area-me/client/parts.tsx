// SPDX-License-Identifier: AGPL-3.0-or-later

import { PREVIEW_CSS, PreviewLabel } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { messages } from './i18n/index.ts';
import { MeIcon } from './icons.tsx';
import { CSS } from './styles.ts';

/** What an unset value shows. */
export const NOT_SET = '–';

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A value changed in steps, usable with arrows and Enter alone (ADR 0141): a capsule of round minus
 * and plus buttons around the value, or, for the large FTP, the value alone and the two buttons in a
 * capsule beside it.
 */
export function Stepper({
  ctx,
  name,
  value,
  testId,
  size = 'compact',
  className,
  disabled = false,
  onStep,
}: {
  readonly ctx: UiContext;
  readonly name: string;
  readonly value: ReactNode;
  readonly testId: string;
  readonly size?: 'hero' | 'compact';
  readonly className?: string;
  readonly disabled?: boolean;
  readonly onStep: (direction: 1 | -1) => void;
}) {
  const text = useMessages(ctx, messages);
  const button = (direction: 1 | -1) => (
    <button
      type="button"
      className="me-step-btn"
      aria-label={direction < 0 ? text.lower(name) : text.raise(name)}
      disabled={disabled}
      onClick={() => onStep(direction)}
    >
      <MeIcon name={direction < 0 ? 'minus' : 'plus'} />
    </button>
  );
  const output = (
    <output className={className} data-testid={testId} aria-label={name}>
      {value}
    </output>
  );
  if (size === 'hero') {
    return (
      <div className="me-ftp-step">
        {output}
        <div className="me-stepper" data-disabled={disabled ? '' : undefined}>
          {button(-1)}
          <span className="me-step-divider" aria-hidden="true" />
          {button(1)}
        </div>
      </div>
    );
  }
  return (
    <div className="me-stepper" data-disabled={disabled ? '' : undefined}>
      {button(-1)}
      {output}
      {button(1)}
    </div>
  );
}

/** The page frame of Me and its editors: the studio background and the shared styles. */
export function MePage({
  editor = false,
  children,
}: {
  readonly editor?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className={`pv-page me-page${editor ? ' me-editor' : ''}`} data-dialog-wide>
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>
      {children}
    </div>
  );
}

/**
 * An editor of Me (ADR 0142): a page of its own with Back to Me on top and, at its foot, Reset on
 * the left, Cancel and Save changes on the right, as the garage's drivetrain editor has them.
 * Nothing is kept before Save; Cancel and Back to Me throw the draft away.
 */
export function EditorFrame({
  ctx,
  eyebrow,
  heading,
  intro,
  children,
  dirty,
  saving,
  invalid = false,
  readOnlyNote,
  refusalNote,
  resetLabel,
  resetDisabled,
  saveRef,
  onReset,
  onCancel,
  onSave,
  testId,
}: {
  readonly ctx: UiContext;
  readonly eyebrow: string;
  readonly heading: string;
  readonly intro: string;
  readonly children: ReactNode;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly invalid?: boolean;
  readonly readOnlyNote?: string | undefined;
  readonly refusalNote?: ReactNode;
  readonly resetLabel: string;
  readonly resetDisabled: boolean;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  readonly onReset: () => void;
  readonly onCancel: () => void;
  readonly onSave: () => void;
  readonly testId: string;
}) {
  const text = useMessages(ctx, messages);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);
  return (
    <MePage editor>
      <header className="me-head" data-testid={testId}>
        <div className="me-head-text">
          <div className="me-crumbs">
            <button ref={back} type="button" className="me-button" aria-label={text.backToMe} onClick={onCancel}>
              <span aria-hidden="true">‹</span>
              {text.title}
            </button>
            <p className="me-eyebrow">{eyebrow}</p>
          </div>
          <div className="me-head-top">
            <h1>{heading}</h1>
            <PreviewLabel />
          </div>
          <p className="me-intro">{intro}</p>
        </div>
      </header>
      {readOnlyNote ? <p className="me-note">{readOnlyNote}</p> : null}
      <div className="me-editor-body">{children}</div>
      <footer className="me-foot" data-testid="editor-actions" data-dirty={dirty ? '' : undefined}>
        <button type="button" className="me-button" disabled={resetDisabled || saving} onClick={onReset}>
          <span aria-hidden="true">↺</span>
          {resetLabel}
        </button>
        <span className="me-foot-spacer" />
        {refusalNote ? (
          <div className="me-warn-note" role="status">
            {refusalNote}
          </div>
        ) : dirty ? (
          <span className="me-foot-note">{text.unsaved}</span>
        ) : null}
        <button type="button" className="me-button" disabled={saving} onClick={onCancel}>
          {text.cancel}
        </button>
        <button
          ref={saveRef}
          type="button"
          className={`me-button${dirty && !invalid ? ' me-primary' : ''}`}
          disabled={!dirty || saving || invalid}
          onClick={onSave}
        >
          {text.saveChanges}
        </button>
      </footer>
    </MePage>
  );
}

/**
 * A section of the Me overview, as the garage has them: a plain heading after a volt slash, its
 * action beside it, no box, no number and no icon.
 */
export function Section({
  heading,
  action,
  children,
  testId,
}: {
  /** Without one the section has no head, as the performance values at the top of Me. */
  readonly heading?: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  return (
    <section className="me-section" data-testid={testId}>
      {heading ? (
        <div className="me-section-head">
          <h2>{heading}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** A panel of an editor, its heading numbered or with an icon badge. */
export function Panel({
  index,
  heading,
  icon,
  action,
  className = '',
  children,
  testId,
}: {
  readonly index?: string;
  readonly heading: string;
  readonly icon?: ReactNode;
  readonly action?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
  readonly testId?: string;
}) {
  return (
    <section className={`me-panel ${className}`} data-testid={testId}>
      <div className="me-panel-head">
        <div className="me-card-heading">
          {index ? <span className="me-sec-index">{index}</span> : null}
          {icon}
          <h2>{heading}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
