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
 * The page frame of Me and its editor: the studio background and the shared styles. Both ask the
 * dialog for the same narrow width, so that the editor opens as wide as the overview.
 */
export function MePage({
  editor = false,
  children,
}: {
  readonly editor?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className={`pv-page me-page${editor ? ' me-editor' : ''}`} data-dialog-narrow>
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>
      {children}
    </div>
  );
}

/**
 * The editor of Me (ADR 0142): a page of its own with Back to Me and its title in one row on top
 * and, at its foot, Reset on the left, Cancel and Save changes on the right, as the garage's
 * drivetrain editor has them.
 * Nothing is kept before Save; Cancel and Back to Me throw the draft away.
 */
export function EditorFrame({
  ctx,
  heading,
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
  readonly heading: string;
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
      <header className="me-ed-head" data-testid={testId}>
        <button ref={back} type="button" className="me-button me-small" aria-label={text.backToMe} onClick={onCancel}>
          <span aria-hidden="true">‹</span>
          {text.title}
        </button>
        <h1>{heading}</h1>
        <PreviewLabel />
      </header>
      {readOnlyNote ? <p className="me-ed-hint">{readOnlyNote}</p> : null}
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
