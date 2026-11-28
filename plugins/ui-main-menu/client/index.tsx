// SPDX-License-Identifier: AGPL-3.0-or-later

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
 * its end the next ride (`menu/section`) and the footer (`menu/footer`: the jobs and the trash, ADR
 * 0096), next to the global actions. Entries of `menu/item` follow one contract (ADR 0058): a
 * `button[data-menu-item]` holding an icon `[data-menu-icon]` and a label `[data-menu-label]`; the
 * menu styles them all alike, as tabs. The footer's entries of that contract are round buttons
 * like the global actions; their labels leave the view but stay the buttons' names.
 */
const CSS = `
.mm-nav { --mm-volt: var(--ridrs-accent);
  display: flex; flex-direction: row; align-items: center; gap: 28px; flex: 1; min-width: 0; }
.mm-brand { flex: none; display: block; width: 104px; height: auto; }
.mm-brand-mark { display: none; }
.mm-list { display: flex; flex-direction: row; align-items: center; gap: 4px; min-width: 0; }
.mm-list .mm-list, .mm-list [data-contribution] { display: contents; }
/* At the end, together, next to the global actions: the next ride and the footer. */
.mm-end { margin-left: auto; display: flex; flex-direction: row; align-items: center; gap: 10px; min-width: 0; }
.mm-section:empty, .mm-footer:empty { display: none; }
.mm-footer { display: flex; flex-direction: row; gap: 10px; }
.mm-section [data-contribution], .mm-footer [data-contribution] { display: contents; }

/* An entry: a tab with its icon and label; the page's own has its label in volt and a volt line
   under it. Nothing is clipped, so the focus ring is always whole. */
.mm-list [data-menu-item] { position: relative; display: flex; align-items: center; gap: 10px;
  padding: 10px 16px; border: 0; border-radius: var(--ridrs-radius); background: transparent;
  color: var(--ridrs-text-muted); font: 500 var(--ridrs-size-body) var(--ridrs-font-text); cursor: pointer;
  white-space: nowrap; transition: background var(--ridrs-ease), color var(--ridrs-ease); }
.mm-list [data-menu-label] { font-family: var(--ridrs-font-display) !important; font-style: italic;
  text-transform: uppercase; letter-spacing: .08em; }
.mm-list [data-menu-item][aria-current="page"] { background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge);
  color: var(--mm-volt); }
.mm-list [data-menu-item][aria-current="page"]::after { content: ""; position: absolute; left: 16px; right: 16px;
  bottom: 4px; height: 2px; border-radius: 1px; background: currentColor; }
.mm-nav [data-menu-icon] { flex: none; width: 20px; height: 20px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }

/* The footer's entries: round like the global actions, with their count at the top right. */
.mm-footer [data-menu-item] { position: relative; display: grid; place-items: center; width: 44px; height: 44px;
  padding: 0; border: 0; border-radius: 50%; background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge);
  color: var(--ridrs-text); cursor: pointer; }
.mm-footer [data-menu-item][aria-current="page"] { background: var(--ridrs-surface-raised); color: var(--mm-volt); }
.mm-footer [data-menu-label] { position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .mm-nav [data-menu-item] { transition: none; } }

[data-breakpoint="medium"] .mm-nav { gap: 16px; }
[data-breakpoint="medium"] .mm-brand, [data-breakpoint="compact"] .mm-brand { display: none; }
[data-breakpoint="medium"] .mm-brand-mark, [data-breakpoint="compact"] .mm-brand-mark { display: block; flex: none;
  width: 28px; height: auto; }
[data-breakpoint="compact"] .mm-nav { gap: 10px; }
[data-breakpoint="compact"] .mm-list [data-menu-item] { padding: 8px 12px; }
[data-breakpoint="compact"] .mm-list [data-menu-icon] { display: none; }
`;

function MainMenuView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const items = useRef<HTMLDivElement>(null);
  // The areas' entries; the menu does not know them.
  useEffect(() => (items.current ? ctx.slot('menu/item', items.current) : undefined), [ctx]);
  // At the end: the next ride, the jobs and the bin, also unknown to the menu.
  const section = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  useEffect(() => (section.current ? ctx.slot('menu/section', section.current) : undefined), [ctx]);
  useEffect(() => (footer.current ? ctx.slot('menu/footer', footer.current) : undefined), [ctx]);

  return (
    <nav className="mm-nav" aria-label={text.menu}>
      <style>{CSS}</style>
      <img className="mm-brand" src={LOGO} alt="" aria-hidden="true" />
      <img className="mm-brand-mark" src={LOGO_MARK} alt="" aria-hidden="true" />
      <div ref={items} className="mm-list" data-testid="slot-menu-item" />
      <div className="mm-end">
        <div ref={section} className="mm-section" data-testid="slot-menu-section" />
        <div ref={footer} className="mm-footer" data-testid="slot-menu-footer" />
      </div>
    </nav>
  );
}

export const MainMenu: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<MainMenuView ctx={ctx} />);
  return () => root.unmount();
};
