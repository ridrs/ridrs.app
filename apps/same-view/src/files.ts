// SPDX-License-Identifier: AGPL-3.0-or-later

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * The route's and the videos' files served by byte ranges on the loopback (ADR 0165), as the
 * route world reads them: the shared code that places a video on a route fetches URLs.
 */
export interface Files {
  /** The URL a file is served at, once it is offered. */
  offer(key: string, name: string, path: string): string;
  close(): Promise<void>;
}

export async function serveFiles(): Promise<Files> {
  const files = new Map<string, string>();
  const server: Server = createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
    const path = files.get(url);
    if (!path) {
      res.writeHead(404).end();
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
  return {
    offer(key, name, path) {
      const url = `/files/${key}/${name}`;
      files.set(url, path);
      return `${origin}${encodeURI(url)}`;
    },
    close: () => new Promise((done) => server.close(() => done())),
  };
}
