// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Dev only (docs/design/unification): the app in a plain browser, without Tauri, to measure the UI.
 * Served by the dev server at `/ui-audit.html`; `vite build` builds `index.html` only, so this is
 * never in the app. The plugins that need Tauri are off, so are the screenshot plugin and the
 * ones the app turns off.
 *
 * Open a dialog, then run `ridrsAudit.measure()` in the console: the dialog's frame, close button,
 * title, header, footer and buttons, in pixels from the frame's edges. Compare the numbers before and
 * after a change with the table in docs/design/unification/README.md.
 */
import { createBundledPluginSource, createConsoleLogger } from '@ridrs/core';
import { nativeProfile } from '@ridrs/host-profiles';
import { bundledPlugins } from './bundled-plugins.ts';
import { startRidrsApp } from './compose.ts';

const NEEDS_TAURI = Object.keys(bundledPlugins.manifests)
  .map((path) => path.split('/').at(-2) ?? '')
  .filter((name) => name.endsWith('-tauri') || name === 'data-picture-webview');

const round = Math.round;

function describeButton(button: HTMLElement, frame: DOMRect): string {
  const box = button.getBoundingClientRect();
  const style = getComputedStyle(button);
  const name = (button.getAttribute('aria-label') ?? button.textContent ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  return [
    `${button.className || button.tagName.toLowerCase()} "${name.slice(0, 24)}"`,
    `${round(box.width)}×${round(box.height)}`,
    `r ${style.borderRadius}`,
    `${style.fontSize}/${style.fontWeight}`,
    `bg ${style.backgroundColor}${style.backgroundImage === 'none' ? '' : ' + gradient'}`,
    `right ${round(frame.right - box.right)} bottom ${round(frame.bottom - box.bottom)}`,
  ].join(' · ');
}

function describeRow(row: Element | null): string | null {
  if (!row) return null;
  const box = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  return `${row.tagName.toLowerCase()}.${String(row.className).split(' ')[0]} ${round(box.width)}×${round(box.height)} · padding ${style.padding} · gap ${style.gap} · border-top ${style.borderTopWidth}`;
}

/** The measurements of the topmost open dialog. */
function measure() {
  const dialogs = [
    ...document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open], [aria-modal="true"]'),
  ].filter((element) => element.getBoundingClientRect().width > 0);
  const dialog = dialogs.at(-1);
  if (!dialog) return { error: 'No dialog is open.' };
  const panel = dialog.querySelector<HTMLElement>('.ms-dialog-panel') ?? dialog;
  const frame = panel.getBoundingClientRect();
  const close = panel.querySelector<HTMLElement>('.ms-dialog-close, [aria-label="Close"]');
  const title = panel.querySelector<HTMLElement>('h1, h2');
  const titleBox = title?.getBoundingClientRect();
  const titleStyle = title ? getComputedStyle(title) : null;
  const buttons = [...panel.querySelectorAll<HTMLElement>('button')].filter(
    (button) => button !== close && button.getBoundingClientRect().width > 0,
  );
  return {
    frame: `${String(panel.className).split(' ')[0]} ${round(frame.width)}×${round(frame.height)} · r ${getComputedStyle(panel).borderRadius}`,
    close: close
      ? `${round(close.getBoundingClientRect().width)} · right ${round(frame.right - close.getBoundingClientRect().right)} top ${round(close.getBoundingClientRect().top - frame.top)}`
      : null,
    title:
      title && titleBox && titleStyle
        ? `"${title.textContent?.trim().slice(0, 30)}" ${titleStyle.fontSize} ${titleStyle.fontFamily.split(',')[0]} ${titleStyle.textTransform} · left ${round(titleBox.left - frame.left)} top ${round(titleBox.top - frame.top)}`
        : null,
    header: describeRow(title?.closest('header, [class*="head"]') ?? null),
    footer: describeRow(panel.querySelector('footer, [class*="foot"]')),
    buttons: buttons.map((button) => describeButton(button, frame)),
  };
}

Object.assign(window, { ridrsAudit: { measure } });

const root = document.getElementById('ridrs');
if (root) {
  startRidrsApp({
    sources: [createBundledPluginSource(bundledPlugins)],
    root,
    logger: createConsoleLogger({ app: 'ridrs-ui-audit' }),
    disabledPlugins: [...nativeProfile.disabledPlugins, 'ui-ride-screenshot', ...NEEDS_TAURI],
    platform: {
      ridrsVersion: __RIDRS_VERSION__,
      runtime: 'tauri',
      os: navigator.platform,
      appVersion: '0.0.0',
    },
  }).catch((error: unknown) => console.error('ridrs UI audit failed to start', error));
}
