// SPDX-License-Identifier: AGPL-3.0-or-later

import { topBarActionCss } from '@ridrs/ui-preview';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

/** The ridrs wordmark: chrome letters and two slashes in the cyan-to-volt gradient. */
const LOGO = new URL('./assets/logo.svg', import.meta.url).href;

/** The two slashes alone, for a narrow window. */
const LOGO_MARK = new URL('./assets/logo-mark.svg', import.meta.url).href;

/**
 * The menu runs across the top of the main screen (ADR 0120): the brand, then the entries, then at
 * its end the footer (`menu/footer`: the jobs and the trash, ADR 0096), next to the global actions;
 * the next ride is a tile on the Ride page (ADR 0123). Entries of `menu/item` follow one contract (ADR 0058): a
 * `button[data-menu-item]` holding an icon `[data-menu-icon]` and a label `[data-menu-label]`; the
 * menu styles them all alike, as tabs. The footer's entries of that contract are round buttons
 * like the global actions; their labels leave the view but stay the buttons' names.
 */
const CSS = `
.mm-nav { --mm-volt: var(--ridrs-accent);
  display: flex; flex-direction: row; align-items: center; gap: 28px; flex: 1; min-width: 0; }
.mm-brand { flex: none; display: block; width: 104px; height: auto; }
.mm-brand-mark { display: none; }
.mm-list { display: flex; flex-direction: row; align-self: stretch; gap: 4px; min-width: 0; }
.mm-list .mm-list, .mm-list [data-contribution] { display: contents; }
/* At the end, next to the global actions: the footer. */
.mm-end { margin-left: auto; display: flex; flex-direction: row; align-items: center; gap: 10px; min-width: 0; }
.mm-footer:empty { display: none; }
.mm-footer { display: flex; flex-direction: row; gap: 10px; }
.mm-footer [data-contribution] { display: contents; }

/* Stretch the tabs to the menu row so the light reaches its divider regardless of font height.
   The compact bar wraps its actions below this row. Keep the focus ring independent. */
.mm-list [data-menu-item] { position: relative; display: flex; align-items: center; gap: 10px;
  padding: 10px 16px; border: 0; border-radius: var(--ridrs-radius); background: transparent;
  color: var(--ridrs-text-muted); font: 500 var(--ridrs-size-body) var(--ridrs-font-text); cursor: pointer;
  white-space: nowrap; transition: background var(--ridrs-ease), color var(--ridrs-ease); }
.mm-list [data-menu-label] { font-family: var(--ridrs-font-display) !important; font-style: italic;
  text-transform: uppercase; letter-spacing: .08em; }
.mm-list [data-menu-item][aria-current="page"] { color: var(--ridrs-text); }
.mm-list [data-menu-item][aria-current="page"]::after { content: ""; position: absolute; pointer-events: none;
  inset-inline: -12%; bottom: calc(-1px - var(--ridrs-menu-inset, 0px)); height: 24px;
  background:
    linear-gradient(90deg, transparent, var(--mm-volt) 40% 60%, transparent) bottom / 100% 2px no-repeat,
    radial-gradient(ellipse 50% 100% at bottom, color-mix(in srgb, var(--mm-volt) 30%, transparent), transparent); }
.mm-nav [data-menu-icon] { flex: none; width: 20px; height: 20px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }

/* The footer's entries: round like the global actions (one rule in the kit); their counts are their own. */
${topBarActionCss('.mm-footer [data-menu-item]')}
.mm-footer [data-menu-label] { position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .mm-nav [data-menu-item] { transition: none; } }

[data-breakpoint="medium"] .mm-nav { gap: 16px; }
[data-breakpoint="medium"] .mm-brand, [data-breakpoint="compact"] .mm-brand { display: none; }
[data-breakpoint="medium"] .mm-brand-mark, [data-breakpoint="compact"] .mm-brand-mark { display: block; flex: none;
  width: 28px; height: auto; }
[data-breakpoint="compact"] .mm-nav { gap: 10px; container-type: inline-size; }
[data-breakpoint="compact"] .mm-list [data-menu-item] { padding: 8px 12px; }
[data-breakpoint="compact"] .mm-list [data-menu-item][aria-current="page"]::after { inset-inline: 0; height: 16px; }
[data-breakpoint="compact"] .mm-list [data-menu-icon] { display: none; }
/* Leave room for both catalogue tabs beside the bin, even with the Mac title bar inset. */
@container (max-width: 274px) {
  [data-breakpoint="compact"] .mm-brand-mark { display: none; }
  [data-breakpoint="compact"] .mm-list [data-menu-item] { padding-inline: var(--ridrs-space-1); }
}
/* The mobile frame gives the brand and navigation their own grid rows. */
[data-mobile] .mm-nav { display: contents; container-type: normal; }
[data-mobile] .mm-brand { display: none; }
[data-mobile] .mm-nav .mm-brand-mark { display: block; grid-area: header; align-self: center;
  width: 28px; margin-left: var(--ridrs-space-4); }
[data-mobile] .mm-list { grid-area: tabs; gap: 0; border-top: 1px solid var(--ridrs-line);
  background: var(--ridrs-surface); }
[data-mobile] .mm-nav .mm-list [data-menu-item] { flex: 1; flex-direction: column; justify-content: center;
  gap: var(--ridrs-space-1); min-height: 64px; padding: 6px; font-size: var(--ridrs-size-small);
  background: transparent; box-shadow: none; }
[data-mobile] .mm-list [data-menu-item][aria-current="page"] { color: var(--mm-volt); }
[data-mobile] .mm-list [data-menu-item][aria-current="page"]::after { display: none; }
[data-mobile] .mm-list [data-menu-icon] { display: block; width: 22px; height: 22px; position: relative; }
[data-mobile] .mm-list [data-menu-item][aria-current="page"]::before { content: ""; position: absolute;
  top: 5px; width: 52px; height: 30px; border-radius: var(--ridrs-radius-pill);
  background: var(--ridrs-surface-raised); }
@media (max-height: 500px) {
  [data-mobile] .mm-nav .mm-list [data-menu-item] { flex-direction: row; gap: 8px; min-height: 48px; }
  [data-mobile] .mm-list [data-menu-item][aria-current="page"]::before { display: none; }
}
`;

function MainMenuView({ ctx, mobile }: { readonly ctx: UiContext; readonly mobile: boolean }) {
  const text = useMessages(ctx, messages);
  const items = useRef<HTMLDivElement>(null);
  // The areas' entries; the menu does not know them.
  useEffect(() => (items.current ? ctx.slot('menu/item', items.current) : undefined), [ctx]);
  // At the end: the jobs and the bin, also unknown to the menu.
  const footer = useRef<HTMLDivElement>(null);
  useEffect(() => (footer.current ? ctx.slot('menu/footer', footer.current) : undefined), [ctx]);

  return (
    <nav className="mm-nav" aria-label={text.menu}>
      <style>{CSS}</style>
      <img className="mm-brand" src={LOGO} alt="" aria-hidden="true" />
      <img className="mm-brand-mark" src={LOGO_MARK} alt="" aria-hidden="true" />
      <div
        ref={items}
        className="mm-list"
        data-testid={mobile ? 'mobile-tabs' : 'slot-menu-item'}
      />
      {!mobile && (
        <div className="mm-end">
          <div ref={footer} className="mm-footer" data-testid="slot-menu-footer" />
        </div>
      )}
    </nav>
  );
}

export const MainMenu: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<MainMenuView ctx={ctx} mobile={!!container.closest('[data-mobile]')} />);
  return () => root.unmount();
};
