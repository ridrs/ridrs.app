// SPDX-License-Identifier: AGPL-3.0-or-later

/** A key press as far as maximizing and minimizing the route map reads it. */
export interface MapKeyPress {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly defaultPrevented: boolean;
  readonly target:
    | EventTarget
    | { readonly tagName?: string; readonly type?: string; readonly isContentEditable?: boolean }
    | null;
}

/** Whether keys pressed on `target` type text: a text field, a text area or editable content. */
function typesText(target: MapKeyPress['target']): boolean {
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

/** Whether a key press is M for toggling the big route map (ADR 0179): no modifier, outside text fields. */
export function isMapKey(event: MapKeyPress): boolean {
  return (
    event.key.toLowerCase() === 'm' &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.defaultPrevented &&
    !typesText(event.target)
  );
}
