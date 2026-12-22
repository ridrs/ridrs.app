// SPDX-License-Identifier: AGPL-3.0-or-later

/** A key press as far as skipping a step reads it. */
export interface SkipKeyPress {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly defaultPrevented: boolean;
  readonly target: EventTarget | null;
}

/** Whether keys pressed on `target` type text: a text field, a text area or editable content. */
function typesText(target: EventTarget | null): boolean {
  if (target === null || typeof target !== 'object') return false;
  const { tagName, type, isContentEditable } = target as {
    readonly tagName?: string;
    readonly type?: string;
    readonly isContentEditable?: boolean;
  };
  return (
    tagName === 'TEXTAREA' ||
    (tagName === 'INPUT' && type !== 'button') ||
    isContentEditable === true
  );
}

/** Whether a key press is S for skipping the step (ADR 0175): no modifier, not typed into a field. */
export function isSkipStepKey(event: SkipKeyPress): boolean {
  return (
    event.key.toLowerCase() === 's' &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.defaultPrevented &&
    !typesText(event.target)
  );
}
