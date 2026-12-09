// SPDX-License-Identifier: AGPL-3.0-or-later

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium, type Page } from 'playwright-core';
import { createServer as createVite, type ViteDevServer } from 'vite';

/**
 * The page of the tool in a headless Chrome (ADR 0165): served by Vite, the route's and the
 * videos' files beside it under `/files/<key>/<name>`, read by byte ranges as the route world
 * reads them.
 */
export interface SameViewPage {
  readonly page: Page;
  /** The URL a file is served at, once it is offered. */
  offer(key: string, name: string, path: string): string;
  close(): Promise<void>;
}

export async function openPage(): Promise<SameViewPage> {
  const files = new Map<string, string>();
  const vite: ViteDevServer = await createVite({
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    server: { middlewareMode: true },
    appType: 'spa',
  });
  const server: Server = createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
    const path = url.startsWith('/files/') ? files.get(url) : undefined;
    if (!path) {
      vite.middlewares(req, res);
      return;
    }
    void stat(path).then(
      ({ size }) => {
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        const start = range ? Number(range[1]) : 0;
        const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
        res.writeHead(range ? 206 : 200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
        });
        createReadStream(path, { start, end }).pipe(res);
      },
      () => {
        res.writeHead(404).end();
      },
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser: Browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({
    deviceScaleFactor: 1,
    viewport: { width: 1600, height: 1000 },
  });
  page.on('pageerror', (error) => console.error(`page: ${error.message}`));
  await page.goto(origin);
  await page.waitForFunction(() => 'sameView' in window);
  return {
    page,
    offer(key, name, path) {
      const url = `/files/${key}/${name}`;
      files.set(url, path);
      return `${origin}${encodeURI(url)}`;
    },
    async close() {
      await browser.close();
      await vite.close();
      await new Promise((done) => server.close(done));
    },
  };
}
