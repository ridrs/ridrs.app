// SPDX-License-Identifier: AGPL-3.0-or-later

import { activityStateChangedEvent, appLinkState } from '@ridrs/contracts';
import { topBarActionCss } from '@ridrs/ui-preview';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import configured from '../layout.json' with { type: 'json' };
import { messages } from './i18n/index.ts';
import { KineticStyle, TOKENS } from './kinetic.tsx';
import {
  BREAKPOINTS,
  type Breakpoint,
  breakpointAt,
  columnsAt,
  type Layout,
  layoutSchema,
  type Tile,
} from './layout.ts';
import { MOBILE_CSS, MobileActions } from './mobile.tsx';

/**
 * The design tokens of ADR 0058: the menu, the top bar and every tile draw with them. The root
 * carries `data-breakpoint`, so contributions can follow the breakpoint in their own style sheets.
 */
const CSS = `
.ms-root { ${TOKENS} --ridrs-page-top: 32px;
  box-sizing: border-box; display: grid; height: 100%; min-height: 100vh; max-height: 100vh;
  grid-template-columns: minmax(0, 1fr); grid-template-areas: "header" "main";
  /* The bar across the top and the page: a slot beside them (an empty overlay) takes no row. */
  grid-template-rows: auto minmax(0, 1fr); grid-auto-rows: 0;
  background: var(--ridrs-bg); color: var(--ridrs-text); font: var(--ridrs-size-body)/1.4 var(--ridrs-font-text); }
.ms-root *, .ms-root *::before, .ms-root *::after { box-sizing: inherit; }
/* Scroll bars: a slim rounded thumb on no track, instead of the grey bar of the system. */
.ms-root ::-webkit-scrollbar { width: 12px; height: 12px; background: transparent; }
.ms-root ::-webkit-scrollbar-track, .ms-root ::-webkit-scrollbar-corner { background: transparent; }
.ms-root ::-webkit-scrollbar-thumb { border: 3px solid transparent; border-radius: var(--ridrs-radius-sm);
  background: rgb(255 255 255 / .16) padding-box; }
.ms-root ::-webkit-scrollbar-thumb:hover { background-color: rgb(255 255 255 / .32); }
.ms-root ::-webkit-scrollbar-thumb:active { background-color: var(--ridrs-info); }
@supports not selector(::-webkit-scrollbar) {
  .ms-root, .ms-root * { scrollbar-width: thin; scrollbar-color: rgb(255 255 255 / .2) transparent; }
}
/* One bar across the top (ADR 0120): the menu, then the global actions at its right. On the Mac the
   window's own buttons sit over its top left (\`--ridrs-title-bar\`), so the bar starts after them. */
.ms-header { grid-area: header; position: relative; z-index: 3; display: flex; align-items: center; gap: 16px;
  --ridrs-menu-inset: var(--ridrs-space-3); min-height: 72px;
  padding: var(--ridrs-menu-inset) 40px var(--ridrs-menu-inset) max(40px, calc(var(--ridrs-title-bar, 0px) * 3));
  border-bottom: 1px solid var(--ridrs-line);
  background: linear-gradient(90deg, rgb(14 21 35 / .7), rgb(7 9 14 / .2) 60%, rgb(0 240 255 / .04)); }
.ms-menu { flex: 1 1 auto; min-width: 0; align-self: stretch; display: flex; }
.ms-menu > [data-contribution] { flex: 1; min-width: 0; display: flex; }
.ms-root[data-breakpoint="compact"] .ms-header { flex-wrap: wrap; gap: 8px; min-height: 0;
  padding: 8px 12px 8px max(12px, calc(var(--ridrs-title-bar, 0px) * 3)); }
.ms-root[data-breakpoint="compact"] .ms-menu { flex-basis: 100%; --ridrs-menu-inset: 0px; }
.ms-root[data-breakpoint="compact"] .ms-actions { margin-left: auto; }
.ms-column { grid-area: main; position: relative; display: flex; flex-direction: column; min-width: 0;
  min-height: 0; overflow: auto; padding-bottom: var(--ms-notifications, 0px);
  scroll-padding-bottom: var(--ms-notifications, 0px); }
/* The notifications (ADR 0268) lie over the page at its bottom: above the tiles, under the bar, the
   briefing and the dialogs. In the page's row, so on the phone they end above the bottom bar. */
.ms-notifications { grid-area: main; align-self: end; justify-self: center; z-index: 2; display: flex;
  flex-direction: column; gap: var(--ridrs-space-2); width: min(720px, 100%); padding: 0 16px 16px;
  pointer-events: none; }
.ms-notifications:not(:has([data-contribution] > *)) { display: none; }
.ms-notifications [data-contribution] > * { pointer-events: auto; }
.ms-actions { flex: none; display: flex; gap: 10px; }
.ms-head { position: relative; z-index: 1; padding: var(--ridrs-page-top) 40px 0; }
/* The backdrop is the stage of the page: it lies behind the top bar and the first row of tiles, ends
   under them and scrolls with them (\`--ms-hero\`, set by useHero): as tall as the hero, or as the
   first row if that is taller, not a wallpaper behind every tile. */
.ms-backdrop { position: absolute; top: 0; left: 0; right: 0; z-index: 0;
  height: var(--ms-hero, clamp(400px, 46vh, 580px)); overflow: hidden;
  /* On wide screens the landscape stays clear to the measured bottom of the first row. */
  mask-image: linear-gradient(to bottom, #000 var(--ms-hero-edge, 72%), transparent);
  -webkit-mask-image: linear-gradient(to bottom, #000 var(--ms-hero-edge, 72%), transparent); }
.ms-backdrop > [data-contribution] { height: 100%; }
.ms-root[data-breakpoint="compact"] .ms-backdrop { height: var(--ms-hero, clamp(280px, 44vh, 400px)); }
.ms-root[data-breakpoint="compact"] .ms-head { padding: 12px 16px 0; }
.ms-actions [data-contribution] { display: contents; }
${topBarActionCss('.ms-actions [data-action]')}
.ms-actions [data-action-icon] { width: 20px; height: 20px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }
.ms-actions [data-action-tone] { position: absolute; top: 2px; right: 2px; width: 11px; height: 11px;
  border: 2px solid var(--ridrs-bg); border-radius: 50%; background: var(--ridrs-text-muted); }
.ms-actions [data-action-tone="ok"] { background: var(--ridrs-ok); }
.ms-actions [data-action-tone="busy"] { background: var(--ridrs-info); }
.ms-actions [data-action-tone="warn"] { background: var(--ridrs-warn); }
.ms-main { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 24px; padding: 24px 40px 32px; }
.ms-root[data-breakpoint="compact"] .ms-main { padding: 16px; }
.ms-outlet { flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; }
.ms-outlet[hidden] { display: none; }
.ms-grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: var(--ridrs-gap); }
.ms-grid > [data-tile] > [data-contribution] { height: 100%; }
/* A screen in a dialog (ADR 0071) floats over the page, which stays as it is beneath it. */
.ms-dialog { position: fixed; inset: 0; z-index: 10; display: grid; place-items: center; padding: 40px; }
.ms-dialog[hidden] { display: none; }
.ms-dialog-panel { display: flex; flex-direction: column; width: min(960px, 100%); max-height: 100%; }
/* A screen that lays out in columns asks for a wider dialog with data-dialog-wide (ADR 0126). */
.ms-dialog-panel:has([data-dialog-wide]) { width: min(1040px, 100%); }
/* A screen of one narrow column asks for a narrower dialog with data-dialog-narrow, of one fixed
   height, so that its pages (Me and its editor) open the same size; their content scrolls inside. */
.ms-dialog-panel:has([data-dialog-narrow]) { width: min(880px, 100%); height: min(820px, 100%); }
.ms-dialog-panel:has([data-dialog-narrow]) > .ms-dialog-body { flex: 1 1 auto; }
/* A screen whose pages must not change the dialog's size asks for one fixed size with
   data-dialog-fixed (ADR 0150): the settings, whichever tab is shown. It scrolls inside. */
.ms-dialog-panel:has([data-dialog-fixed]) { width: min(1120px, 100%); height: min(760px, 100%); }
.ms-dialog-panel:has([data-dialog-fixed]) > .ms-dialog-body { flex: 1 1 auto; overflow: hidden;
  grid-template-rows: minmax(0, 1fr); }
.ms-dialog-panel:focus { outline: none; }
.ms-dialog-body { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; overflow: auto; }
.ms-root[data-breakpoint="compact"] .ms-dialog { padding: 0; }
.ms-root[data-breakpoint="compact"] .ms-dialog-panel { width: 100%; height: 100%; border: 0;
  border-radius: 0; }
`;

/** The breakpoint of the window's width, following it through media queries. */
function useBreakpoint(view: Window): Breakpoint {
  const [breakpoint, setBreakpoint] = useState(() => breakpointAt(view.innerWidth));
  useEffect(() => {
    const update = () => setBreakpoint(breakpointAt(view.innerWidth));
    const queries = BREAKPOINTS.filter(([, from]) => from > 0).map(([, from]) =>
      view.matchMedia(`(min-width: ${from}px)`),
    );
    for (const query of queries) query.addEventListener('change', update);
    update();
    return () => {
      for (const query of queries) query.removeEventListener('change', update);
    };
  }, [view]);
  return breakpoint;
}

/** A container that holds the one configured contribution of an extension point. */
function useSlot(ctx: UiContext, point: string, contribution: string | undefined) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current || !contribution) {
      return undefined;
    }
    // The shell tears the contribution down after this root's commit (its own React root races
    // otherwise).
    return ctx.slot(point, container.current, { contribution });
  }, [ctx, point, contribution]);
  return container;
}

/**
 * One cell of the grid. A cell whose contribution shows nothing (its plugin is not running, or it
 * has nothing to say) is hidden, so it leaves no gap.
 */
function Cell({
  ctx,
  tile,
  columns,
}: {
  readonly ctx: UiContext;
  readonly tile: Tile;
  readonly columns: number;
}) {
  const cell = useSlot(ctx, 'main/tile', tile.contribution);
  useLayoutEffect(() => {
    const element = cell.current;
    if (!element) {
      return;
    }
    const update = () => {
      element.hidden = element.querySelector('[data-contribution] > *') === null;
    };
    const observer = new MutationObserver(update);
    observer.observe(element, { childList: true, subtree: true });
    update();
    return () => observer.disconnect();
  }, [cell]);
  return (
    <div
      ref={cell}
      data-tile={tile.contribution}
      data-columns={columns}
      style={{ gridColumn: `span ${columns}` }}
    />
  );
}

/** The configured top bar: shown on Today only, and not at the compact breakpoint. */
function TopBar({
  ctx,
  contribution,
  hidden,
}: {
  readonly ctx: UiContext;
  readonly contribution: string;
  readonly hidden: boolean;
}) {
  const topBar = useSlot(ctx, 'main/top-bar', contribution);
  return <header data-testid="slot-main-top-bar" ref={topBar} hidden={hidden} />;
}

/** The configured backdrop: behind the top bar and the first tiles, and behind a modal screen. */
function Backdrop({
  ctx,
  contribution,
}: {
  readonly ctx: UiContext;
  readonly contribution: string;
}) {
  const backdrop = useSlot(ctx, 'main/backdrop', contribution);
  return <div className="ms-backdrop" data-testid="slot-main-backdrop" ref={backdrop} />;
}

/** One global action of the layout: a `button[data-action]` that the actions row styles. */
function Action({ ctx, contribution }: { readonly ctx: UiContext; readonly contribution: string }) {
  const action = useSlot(ctx, 'main/action', contribution);
  return <div ref={action} data-action-slot={contribution} style={{ display: 'contents' }} />;
}

/** A layer over everything: it places itself, and shows nothing while it has nothing to say. */
function Overlay({
  ctx,
  contribution,
}: {
  readonly ctx: UiContext;
  readonly contribution: string;
}) {
  const overlay = useSlot(ctx, 'main/overlay', contribution);
  return <div ref={overlay} data-overlay-slot={contribution} style={{ display: 'contents' }} />;
}

/** One notification of the layout: it shows nothing while it has nothing to say. */
function Notification({
  ctx,
  contribution,
}: {
  readonly ctx: UiContext;
  readonly contribution: string;
}) {
  const notification = useSlot(ctx, 'main/notification', contribution);
  return (
    <div ref={notification} data-notification-slot={contribution} style={{ display: 'contents' }} />
  );
}

/**
 * The notifications at the bottom of the page (ADR 0268). They lie over it, so the page gets as much
 * room at its end as they are tall (`--ms-notifications`): its last tile can always be scrolled free.
 */
function Notifications({
  ctx,
  contributions,
  inert,
}: {
  readonly ctx: UiContext;
  readonly contributions: readonly string[];
  readonly inert: boolean;
}) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = place.current;
    const root = element?.parentElement;
    if (!element || !root) return undefined;
    const observer = new ResizeObserver(() =>
      root.style.setProperty('--ms-notifications', `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--ms-notifications');
    };
  }, []);
  return (
    <div
      ref={place}
      className="ms-notifications"
      data-testid="slot-main-notification"
      inert={inert}
      aria-hidden={inert || undefined}
    >
      {contributions.map((contribution) => (
        <Notification key={contribution} ctx={ctx} contribution={contribution} />
      ))}
    </div>
  );
}

/** The hero's height: a share of the window, within bounds, by the breakpoint. */
const HERO: Readonly<
  Record<Breakpoint, { readonly share: number; readonly min: number; readonly max: number }>
> = {
  wide: { share: 0.46, min: 420, max: 600 },
  medium: { share: 0.44, min: 380, max: 520 },
  compact: { share: 0.44, min: 280, max: 400 },
};
/** The room under the first row before the stage ends. */
const HERO_FOOT = { wide: 88, medium: 40, compact: 40 };

/**
 * The hero, the stage at the top of the tiles' page: the backdrop is a share of the window tall,
 * and at least reaches under the first row of tiles that show something (`--ms-hero` on the
 * column). The tiles keep their own height: the picture shows beneath and beside them. Layout only.
 */
function useHero(grid: RefObject<HTMLDivElement | null>, breakpoint: Breakpoint) {
  useLayoutEffect(() => {
    const element = grid.current;
    const column = element?.closest<HTMLElement>('.ms-column');
    const view = element?.ownerDocument.defaultView;
    if (!element || !column || !view) return undefined;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const { share, min, max } = HERO[breakpoint];
      const hero = Math.round(Math.min(max, Math.max(min, view.innerHeight * share)));
      const top = column.getBoundingClientRect().top - column.scrollTop;
      const cells = [...element.children].filter(
        (cell): cell is HTMLElement => cell instanceof HTMLElement,
      );
      const shown = cells.filter((cell) => !cell.hidden);
      const first = Math.min(...shown.map((cell) => cell.getBoundingClientRect().top));
      let bottom = 0;
      for (const cell of shown) {
        const box = cell.getBoundingClientRect();
        if (Math.abs(box.top - first) < 1) bottom = Math.max(bottom, box.bottom - top);
      }
      const edge = Math.round(bottom);
      column.style.setProperty('--ms-hero', `${Math.max(hero, edge + HERO_FOOT[breakpoint])}px`);
      if (breakpoint === 'wide') {
        column.style.setProperty('--ms-hero-edge', `${edge || Math.round(hero * 0.8)}px`);
      }
    };
    const schedule = () => {
      if (!frame) frame = view.requestAnimationFrame(measure);
    };
    const resized = new ResizeObserver(schedule);
    resized.observe(element);
    const changed = new MutationObserver(schedule);
    changed.observe(element, {
      attributes: true,
      attributeFilter: ['hidden'],
      subtree: false,
      childList: true,
    });
    for (const cell of element.children)
      changed.observe(cell, { attributes: true, attributeFilter: ['hidden'] });
    view.addEventListener('resize', schedule);
    measure();
    return () => {
      if (frame) view.cancelAnimationFrame(frame);
      resized.disconnect();
      changed.disconnect();
      view.removeEventListener('resize', schedule);
      column.style.removeProperty('--ms-hero');
      column.style.removeProperty('--ms-hero-edge');
    };
  }, [grid, breakpoint]);
}

/** The tiles: what the main screen shows while no other screen is in its content area. */
function Home({
  ctx,
  layout,
  breakpoint,
}: {
  readonly ctx: UiContext;
  readonly layout: Layout;
  readonly breakpoint: Breakpoint;
}) {
  const grid = useRef<HTMLDivElement>(null);
  useHero(grid, breakpoint);
  return (
    <main className="ms-main">
      <div ref={grid} className="ms-grid" data-testid="slot-main-tile">
        {layout.tiles.map((tile) => (
          <Cell
            key={tile.contribution}
            ctx={ctx}
            tile={tile}
            columns={columnsAt(tile, breakpoint)}
          />
        ))}
      </div>
    </main>
  );
}

/**
 * The dialog over the page: a screen of `dialogs` in the layout. While it is open, the page beneath
 * it is inert, so the arrows stay in the dialog; it starts with the focus on its panel and gives
 * the focus back to where it was once it closes. Back, Close and the backdrop leave the screen.
 */
function Dialog({
  ctx,
  open,
  container,
}: {
  readonly ctx: UiContext;
  readonly open: boolean;
  readonly container: RefObject<HTMLDivElement | null>;
}) {
  const text = useMessages(ctx, messages);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  // In the effect, not its cleanup: the page beneath is no longer inert only once it committed.
  useLayoutEffect(() => {
    if (open) {
      opener.current = panel.current?.ownerDocument.activeElement ?? null;
      panel.current?.focus();
    } else if (opener.current) {
      const back = opener.current;
      opener.current = null;
      if (back instanceof HTMLElement && back.isConnected) {
        back.focus();
      }
    }
  }, [open]);
  return (
    // The backdrop is a pointer's way out; keys leave with Back.
    <div
      className="ms-dialog pv-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      hidden={!open}
      data-testid="main-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget) ctx.leave();
      }}
    >
      <div ref={panel} className="ms-dialog-panel pv-dialog-frame" tabIndex={-1}>
        {open ? (
          <button
            type="button"
            className="ms-dialog-close pv-dialog-close"
            aria-label={text.close}
            onClick={() => ctx.leave()}
          />
        ) : null}
        <div ref={container} className="ms-dialog-body" />
      </div>
    </div>
  );
}

function MainScreenView({
  ctx,
  layout,
  view,
  mobile,
}: {
  readonly mobile: boolean;
  readonly ctx: UiContext;
  readonly layout: Layout;
  readonly view: Window;
}) {
  const breakpoint = useBreakpoint(view);
  const [expanded, setExpanded] = useState(false);
  const menu = useSlot(ctx, 'main/menu', layout.menu);
  // The screens the layout names take the place of the top bar and the tiles; the menu stays.
  // Its dialog screens open over the page, which stays as it is (ADR 0071).
  const outlet = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ readonly screen: string; readonly page: string }>();
  useEffect(() => ctx.onNavigated((screen, page) => setShown({ screen, page })), [ctx]);
  useEffect(
    () =>
      outlet.current && dialog.current
        ? ctx.outlet(outlet.current, {
            screens: layout.screens,
            dialog: { container: dialog.current, screens: layout.dialogs },
          })
        : undefined,
    [ctx, layout],
  );
  // A link `ridrs://activity/<id>` to a ride of this device opens its debriefing (ADR 0079), only from
  // the main screen: a link never takes the rider out of a ride. The first delivery is the link that
  // is there already; one that is older than this page is not news.
  const mountedAt = useRef(Date.now());
  const seenLink = useRef(0);
  const onMain = shown === undefined || shown.screen === 'main';
  useEffect(
    () =>
      ctx.state.watch(appLinkState, ({ entries }) => {
        const link = entries.get('activity');
        if (link && link.at > seenLink.current && link.at >= mountedAt.current - 5000 && onMain) {
          seenLink.current = link.at;
          ctx.navigate('debriefing');
        }
      }),
    [ctx, onMain],
  );
  const framing = shown !== undefined && layout.screens.includes(shown.page);
  // A modal screen covers the bar; its stage shows the backdrop, dimmed, behind the dialog (ADR 0130).
  const modal = framing && layout.modals.includes(shown.page);
  const open =
    shown !== undefined && shown.screen !== shown.page && layout.dialogs.includes(shown.screen);

  useEffect(() => {
    if (open || modal) setExpanded(false);
  }, [open, modal]);

  // Navigation follows the activity state, not the click: a replayed "running" state after a
  // reload leads back into the ride as well.
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'running' || payload.state === 'paused') {
          ctx.navigate('activity');
        }
      }),
    [ctx],
  );

  // Reading order is the keyboard's order (ADR 0045): the bar across the top with the menu and
  // the global actions (ADR 0120; the top bar holds nothing to focus), the backdrop (a picture and
  // its credits, nothing to focus), the top bar, then the tiles
  // or the screen in the content area, then the notifications over it, then the dialog. The top bar and the tiles are unmounted
  // while another screen is there; the bar stays.
  // Beneath a dialog the page is inert and hidden from assistive technology.
  return (
    <div className="ms-root" data-testid="main-layout" data-breakpoint={breakpoint}>
      <style>{CSS}</style>
      {mobile && <style>{MOBILE_CSS}</style>}
      <KineticStyle doc={view.document} />
      <div
        className="ms-header"
        data-testid="main-header"
        inert={open || modal}
        aria-hidden={open || modal || undefined}
      >
        {layout.menu ? (
          <div className="ms-menu" data-testid="slot-main-menu" ref={menu} inert={expanded} />
        ) : null}
        {mobile ? (
          <MobileActions ctx={ctx} expanded={expanded} setExpanded={setExpanded}>
            {(layout.mobileActions ?? layout.actions).map((action) => (
              <Action key={action} ctx={ctx} contribution={action} />
            ))}
          </MobileActions>
        ) : layout.actions.length > 0 ? (
          <div className="ms-actions" data-testid="slot-main-action">
            {layout.actions.map((action) => (
              <Action key={action} ctx={ctx} contribution={action} />
            ))}
          </div>
        ) : null}
      </div>
      <div className="ms-column" inert={open || expanded} aria-hidden={open || undefined}>
        {layout.backdrop && (!framing || modal) ? (
          <Backdrop ctx={ctx} contribution={layout.backdrop} />
        ) : null}
        {layout.topBar && !framing ? (
          <div className="ms-head">
            <TopBar ctx={ctx} contribution={layout.topBar} hidden={breakpoint === 'compact'} />
          </div>
        ) : null}
        {framing ? null : <Home ctx={ctx} layout={layout} breakpoint={breakpoint} />}
        <div className="ms-outlet" data-testid="main-outlet" ref={outlet} hidden={!framing} />
      </div>
      <Notifications
        ctx={ctx}
        contributions={layout.notifications}
        inert={open || modal || expanded}
      />
      <Dialog ctx={ctx} open={open} container={dialog} />
      {layout.overlays.map((overlay) => (
        <Overlay key={overlay} ctx={ctx} contribution={overlay} />
      ))}
    </div>
  );
}

export const MainScreen: UiComponent = (container, ctx) => {
  // An invalid layout fails the screen (client-load-failure) instead of guessing.
  const layout = layoutSchema.parse(configured);
  const view = container.ownerDocument.defaultView;
  if (!view) {
    throw new Error('The main screen needs a window');
  }
  const root = createRoot(container);
  root.render(
    <MainScreenView
      ctx={ctx}
      layout={layout}
      view={view}
      mobile={!!container.closest('[data-mobile]')}
    />,
  );
  return () => root.unmount();
};
