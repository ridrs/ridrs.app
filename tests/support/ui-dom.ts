// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { After, AfterAll, Before } from '@cucumber/cucumber';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { configure } from '@testing-library/dom';
import type { RidrsWorld } from './world.ts';

// @ui scenarios render the real shell and UI plugins into a headless DOM (happy-dom), in the same
// process as the host - the way the native app runs them in its WebView. React keeps module-level
// references to the DOM globals, so the DOM is registered once per run; the `ui` profile in
// cucumber.mjs runs these scenarios in their own process, apart from Node-only scenarios.
Before({ tags: '@ui' }, function (this: RidrsWorld) {
  if (!GlobalRegistrator.isRegistered) {
    // happy-dom brings its own WritableStream and TransformStream but keeps Node's ReadableStream:
    // a pipe across the two breaks (zip.js in the media plugins). A WebView has one set; so do we.
    const { WritableStream, TransformStream } = globalThis;
    GlobalRegistrator.register({ url: 'http://localhost/' });
    Object.assign(globalThis, { WritableStream, TransformStream });
    readFileUrls();
    // The simulated trainer plays in real time; its steady state arrives after about two seconds.
    configure({ asyncUtilTimeout: 5000 });
  }
  this.uiEnabled = true;
  watchUnmountRaces();
});

/**
 * React roots of UI components unmounted while another root renders: React logs the race, finishes
 * the unmount later and then finds its nodes gone (`removeChild`, `NotFoundError`). The native app
 * logged dozens of them after a start (2026-11-13); no scenario may provoke one.
 */
const unmountRaces: string[] = [];
const RACE = /synchronously unmount a root|NotFoundError|removeChild/;
let stopWatchingRaces: (() => void) | undefined;

function textOf(value: unknown): string {
  return value instanceof Error ? `${value.name}: ${value.message}` : String(value);
}

function watchUnmountRaces(): void {
  unmountRaces.length = 0;
  const { error } = console;
  console.error = (...args: unknown[]) => {
    const text = args.map(textOf).join(' ');
    if (RACE.test(text)) {
      unmountRaces.push(text);
    }
    error.apply(console, args);
  };
  const onError = (event: ErrorEvent) => {
    const text = textOf(event.error ?? event.message);
    if (RACE.test(text)) {
      unmountRaces.push(text);
    }
  };
  window.addEventListener('error', onError);
  stopWatchingRaces = () => {
    console.error = error;
    window.removeEventListener('error', onError);
  };
}

// Defined after the general After hook, so it runs before it: views are unmounted while the DOM
// still exists and React finishes the work their unmounting scheduled.
After({ tags: '@ui' }, async function (this: RidrsWorld) {
  await this.disposeHost();
  await happyDom().waitUntilComplete();
  document.body.replaceChildren();
  // Scenarios may resize the window; the next one starts at happy-dom's default width again.
  happyDom().setViewport({ width: 1024, height: 768 });
  stopWatchingRaces?.();
  stopWatchingRaces = undefined;
  if (unmountRaces.length > 0) {
    throw new Error(
      `React unmounted a root while rendering (${unmountRaces.length}x):\n${[...new Set(unmountRaces)].join('\n')}`,
    );
  }
});

AfterAll(async () => {
  if (GlobalRegistrator.isRegistered) {
    await GlobalRegistrator.unregister();
  }
});

interface HappyDom {
  waitUntilComplete(): Promise<void>;
  setViewport(viewport: { width: number; height: number }): void;
}

function happyDom(): HappyDom {
  return (globalThis as unknown as { happyDOM: HappyDom }).happyDOM;
}

/**
 * The media storage of the scenarios hands out `file:` URLs where the native app hands out asset
 * URLs a WebView fetches (ADR 0131). happy-dom fetches no `file:` URL: here they are read from the
 * disk, so a world can load the files of its route as in the app.
 */
function readFileUrls(): void {
  const fetchOther = globalThis.fetch;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith('file:')) return fetchOther(input, init);
    try {
      const bytes = await readFile(fileURLToPath(url));
      // A range, as the asset protocol answers one (a terrain file is read by its tiles, ADR 0161).
      const range = /^bytes=(\d+)-(\d*)$/.exec(
        new Headers(input instanceof Request ? input.headers : init?.headers).get('range') ?? '',
      );
      if (!range) return new Response(bytes);
      const from = Number(range[1]);
      const to = Math.min(bytes.length - 1, range[2] ? Number(range[2]) : bytes.length - 1);
      return new Response(bytes.subarray(from, to + 1), {
        status: 206,
        headers: { 'Content-Range': `bytes ${from}-${to}/${bytes.length}` },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}
