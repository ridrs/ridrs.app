// SPDX-License-Identifier: AGPL-3.0-or-later

import { topBarActionCss } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { messages } from './i18n/index.ts';

/** The two bars flank the scroll container. Its own grid row keeps the last card reachable. */
export const MOBILE_CSS = `
[data-mobile] .ms-root[data-breakpoint] {
  grid-template-areas: "header" "main" "tabs";
  grid-template-rows: 52px minmax(0, 1fr) auto;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
[data-mobile] .ms-header, [data-mobile] .ms-menu, [data-mobile] .ms-menu > [data-contribution] { display: contents; }
[data-mobile] .ms-column { border-top: 1px solid var(--ridrs-line); scrollbar-width: none; }
[data-mobile] .ms-column::-webkit-scrollbar { display: none; }
[data-mobile] .ms-root[data-breakpoint="compact"] .ms-head { padding: 0; }
[data-mobile] .ms-root[data-breakpoint] .ms-dialog { padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
.ms-tools { grid-area: header; position: relative; z-index: 4; place-self: center end;
  margin-right: var(--ridrs-space-4); }
${topBarActionCss('.ms-toggle')}
.ms-toggle::before { content: ""; width: 18px; height: 2px; background: currentColor;
  box-shadow: 0 6px currentColor, 0 -6px currentColor; }
/* Mirror the action's live tone without subscribing to any device data in the layout. */
.ms-tools:has([data-action-tone="ok"]) { --ms-tone: var(--ridrs-ok); }
.ms-tools:has([data-action-tone="busy"]) { --ms-tone: var(--ridrs-info); }
.ms-tools:has([data-action-tone="warn"]) { --ms-tone: var(--ridrs-warn); }
.ms-tools:has([data-action-tone]) .ms-toggle::after { content: ""; position: absolute; top: 1px; right: 1px;
  width: 12px; height: 12px; border: 2px solid var(--ridrs-bg); border-radius: 50%;
  background: var(--ms-tone, var(--ridrs-text-muted)); }
.ms-dismiss { position: fixed; inset: 0; background: rgb(0 0 0 / .24); }
.ms-popup:not([hidden]) { position: absolute; right: 0; top: calc(100% + 6px);
  display: flex; flex-direction: column; gap: 0; overflow-y: auto;
  width: min(244px, calc(100vw - 32px)); max-height: calc(100dvh - 68px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  padding: var(--ridrs-space-2); background: var(--ridrs-surface);
  border: 1px solid var(--ridrs-line); border-radius: var(--ridrs-radius-lg); box-shadow: var(--ridrs-shadow); }
.ms-popup [data-menu-icon] { width: 20px; height: 20px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }
.ms-popup:not([hidden]) :is([data-action], [data-menu-item]) {
  position: relative; display: flex; align-items: center; flex: none; gap: var(--ridrs-space-4);
  padding: 0 var(--ridrs-space-3); min-height: 48px; width: 100%; color: var(--ridrs-text);
  border: 0; border-radius: var(--ridrs-radius-sm); background: transparent; box-shadow: none; font: inherit; }
.ms-popup [data-action]::after { content: attr(aria-label); }
.ms-popup [data-action-tone] { top: calc(50% - 6px); right: 12px; }
.ms-popup [data-menu-item][aria-current="page"] { color: var(--ridrs-accent); }
.ms-extras:has([data-menu-item]) { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--ridrs-line); }
/* A footer contribution can arm itself as a drop target even while the menu is closed. */
.ms-popup[hidden] { display: none; }
.ms-popup[hidden]:has([data-armed]) { display: block; position: absolute; top: 0; right: 56px; }
.ms-popup[hidden] :is([data-action], [data-menu-item]:not([data-armed]), [data-menu-label]) { display: none; }
.ms-popup[hidden] .ms-extras { padding: 0; margin: 0; border: 0; }
${topBarActionCss('.ms-popup[hidden] [data-armed]')}
`;

/** Keep the actions and footer mounted for status, counts and drag targets. */
export function MobileActions({
  ctx,
  expanded,
  setExpanded,
  children,
}: {
  readonly ctx: UiContext;
  readonly expanded: boolean;
  readonly setExpanded: (value: boolean) => void;
  readonly children: ReactNode;
}) {
  const text = useMessages(ctx, messages);
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  useEffect(() => (footer.current ? ctx.slot('menu/footer', footer.current) : undefined), [ctx]);
  const close = useCallback(() => {
    toggle.current?.focus();
    setExpanded(false);
  }, [setExpanded]);
  useLayoutEffect(() => {
    if (!expanded) return;
    panel.current?.querySelector('button')?.focus();
    return ctx.onBack(close);
  }, [ctx, expanded, close]);
  return (
    <div className="ms-tools">
      {expanded && <div className="ms-dismiss" aria-hidden="true" onClick={close} />}
      <button
        type="button"
        ref={toggle}
        className="ms-toggle"
        aria-label={text.menu}
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => (expanded ? close() : setExpanded(true))}
      />
      <div
        className="ms-actions ms-popup"
        role="group"
        id={id}
        ref={panel}
        aria-label={text.menu}
        hidden={!expanded}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) close();
        }}
      >
        {children}
        <div className="ms-extras" ref={footer} data-testid="slot-menu-footer" />
      </div>
    </div>
  );
}
