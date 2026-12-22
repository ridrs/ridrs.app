// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';

/** The 20 s test pattern in fragments of a second, as YouTube's videos come (ADR 0161). */
export const FRAGMENTED_TEST_PATTERN = resolve(
  import.meta.dirname,
  '../../packages/video-playback/src/fixtures/long-test-pattern-fragmented.mp4',
);

/**
 * A video host like YouTube's (ADR 0178): one file by range at `/video?t=<token>`. It takes one
 * token; a URL with another is refused with 403, as an expired YouTube URL is.
 */
export interface SimulatedVideoHost {
  readonly bytes: Uint8Array;
  /** The requests it answered: the range asked for and how far ahead the reader asked to read. */
  readonly requests: { readonly range?: string; readonly readAhead?: number }[];
  /** The URL of the video with `token`. */
  url(token: string): string;
  /** From now on only `token` is taken. */
  take(token: string): void;
  answerFromStart(): void;
  close(): Promise<void>;
}

export async function simulatedVideoHost(file: string, token: string): Promise<SimulatedVideoHost> {
  const bytes = new Uint8Array(readFileSync(file));
  let taken = token;
  let wrongInterval = false;
  const requests: { range?: string; readAhead?: number }[] = [];
  const server: Server = createServer((request, response) => {
    const ahead = request.headers['ridrs-read-ahead'];
    requests.push({
      ...(request.headers.range ? { range: request.headers.range } : {}),
      ...(typeof ahead === 'string' ? { readAhead: Number(ahead) } : {}),
    });
    if (request.method === 'OPTIONS') {
      response
        .writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'range, ridrs-read-ahead',
        })
        .end();
      return;
    }
    const asked = new URL(request.url ?? '/', 'http://host').searchParams.get('t');
    if (asked !== taken) {
      response.writeHead(403).end();
      return;
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
    if (!range) {
      response.writeHead(200, { 'Content-Length': bytes.length }).end(bytes);
      return;
    }
    const requested = Number(range[1]);
    const to = Math.min(bytes.length - 1, range[2] ? Number(range[2]) : bytes.length - 1);
    const from = wrongInterval ? 0 : requested;
    const end = to - requested + from;
    if (requested >= bytes.length) {
      response.writeHead(416, { 'Content-Range': `bytes */${bytes.length}` }).end();
      return;
    }
    response
      .writeHead(206, {
        'Content-Range': `bytes ${from}-${end}/${bytes.length}`,
        'Content-Length': end - from + 1,
      })
      .end(bytes.subarray(from, end + 1));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    bytes,
    requests,
    url: (given) => `http://127.0.0.1:${port}/video?t=${encodeURIComponent(given)}`,
    answerFromStart() {
      wrongInterval = true;
    },
    take(next) {
      taken = next;
    },
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}
