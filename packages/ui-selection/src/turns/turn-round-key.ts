// SPDX-License-Identifier: AGPL-3.0-or-later

/** A key press as far as turning round reads it. */
export interface TurnRoundKeyPress {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly defaultPrevented: boolean;
  readonly target: EventTarget | { readonly tagName?: string; readonly type?: string } | null;
}

/** Whether keys pressed on `target` type text: a text field, a text area or editable content. */
function typesText(target: TurnRoundKeyPress['target']): boolean {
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

/** Whether a key press is R for turning round (ADR 0170): no modifier, not typed into a field. */
export function isTurnRoundKey(event: TurnRoundKeyPress): boolean {
  return (
    event.key.toLowerCase() === 'r' &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.defaultPrevented &&
    !typesText(event.target)
  );
}
