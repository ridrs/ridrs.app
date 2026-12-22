// SPDX-License-Identifier: AGPL-3.0-or-later

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  type MediaStream,
  type MediaStreamNeed,
  type MediaStreamSource,
  type MediaStreamState,
  mediaRangeSize,
} from '@ridrs/contracts';

/** How long before its end a URL is said to expire (ADR 0178). */
export const RENEW_BEFORE = 30 * 60_000;

/** How long a read waits for its bytes, a new URL included. */
export const READ_TIMEOUT = 30_000;

/** The most bytes one range answer carries, as the native app's scheme. */
const MAX_RANGE = 16 * 1024 * 1024;

/** The header of a read that says how far to read ahead; the native app reads ahead, this server does not. */
const READ_AHEAD = 'ridrs-read-ahead';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'content-range, content-length, accept-ranges',
  'Accept-Ranges': 'bytes',
};

interface Entry {
  source: MediaStreamSource;
  needsUrl?: MediaStreamNeed;
  failed?: string;
  readonly onChange: (state: MediaStreamState) => void;
  /** Reads that wait for a new URL. */
  readonly waiting: Set<() => void>;
  expiry?: ReturnType<typeof setTimeout>;
}

const stateOf = (entry: Entry): MediaStreamState => ({
  size: entry.source.size,
  cached: 0,
  ...(entry.needsUrl ? { needsUrl: entry.needsUrl } : {}),
  ...(entry.failed ? { failed: entry.failed } : {}),
});

/**
 * Streams of `storage.media` for the headless host and the scenarios (ADR 0178): a server on the
 * loopback that answers ranges of a streamed path from its source, without a cache. A refused URL
 * holds the reads until a new one comes, up to `readTimeout`; the server says when a URL expires.
 * It does not measure the rate, so it never says a URL is throttled.
 */
export class NodeStreams {
  readonly #streams = new Map<string, Entry>();
  readonly #readTimeout: number;
  #server?: Server;
  #port?: number;

  constructor(readTimeout = READ_TIMEOUT) {
    this.#readTimeout = readTimeout;
  }

  /** The URL of the stream at `path`; none where no stream is open there. */
  url(path: string): string | undefined {
    return this.#streams.has(path) && this.#port
      ? `http://127.0.0.1:${this.#port}/${encodeURIComponent(path)}`
      : undefined;
  }

  async open(
    path: string,
    source: MediaStreamSource,
    onChange: (state: MediaStreamState) => void,
  ): Promise<MediaStream> {
    await this.#listen();
    this.#end(path);
    const entry: Entry = { source, onChange, waiting: new Set() };
    this.#streams.set(path, entry);
    this.#watchExpiry(entry);
    return {
      renew: async (next) => this.#renew(entry, next),
      state: async () => stateOf(entry),
      close: async () => {
        if (this.#streams.get(path) === entry) this.#end(path);
      },
    };
  }

  #renew(entry: Entry, next: MediaStreamSource): void {
    if (next.size !== entry.source.size) {
      entry.failed = `the new URL's size is ${next.size}, not ${entry.source.size}`;
      this.#wake(entry);
      entry.onChange(stateOf(entry));
      throw new Error(entry.failed);
    }
    entry.source = next;
    delete entry.needsUrl;
    this.#watchExpiry(entry);
    this.#wake(entry);
    entry.onChange(stateOf(entry));
  }

  #watchExpiry(entry: Entry): void {
    clearTimeout(entry.expiry);
    const { expires } = entry.source;
    if (expires === undefined) return;
    entry.expiry = setTimeout(
      () => {
        if (entry.needsUrl || entry.failed) return;
        entry.needsUrl = 'expiring';
        entry.onChange(stateOf(entry));
      },
      Math.max(0, expires - RENEW_BEFORE - Date.now()),
    );
    entry.expiry.unref();
  }

  #wake(entry: Entry): void {
    for (const wake of entry.waiting) wake();
    entry.waiting.clear();
  }

  #end(path: string): void {
    const entry = this.#streams.get(path);
    if (!entry) return;
    this.#streams.delete(path);
    clearTimeout(entry.expiry);
    this.#wake(entry);
    if (this.#streams.size === 0) {
      this.#server?.close();
      this.#server = undefined;
      this.#port = undefined;
    }
  }

  async #listen(): Promise<void> {
    if (this.#server) return;
    const server = createServer((request, response) => {
      this.#answer(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(500, CORS);
        response.end();
      });
    });
    this.#server = server;
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    server.unref();
    this.#port = (server.address() as AddressInfo).port;
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === 'OPTIONS') {
      response
        .writeHead(204, {
          ...CORS,
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': `range, ${READ_AHEAD}`,
          'Access-Control-Max-Age': '600',
        })
        .end();
      return;
    }
    const path = decodeURIComponent(
      new URL(request.url ?? '/', 'http://streams').pathname.slice(1),
    );
    const entry = this.#streams.get(path);
    if (!entry) {
      response.writeHead(404, CORS).end();
      return;
    }
    const size = entry.source.size;
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
    const from = range ? Number(range[1]) : 0;
    if (from >= size) {
      response.writeHead(416, { ...CORS, 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    const to = Math.min(size - 1, range?.[2] ? Number(range[2]) : size - 1, from + MAX_RANGE - 1);
    const head = {
      ...CORS,
      'Content-Range': `bytes ${from}-${to}/${size}`,
      'Content-Length': String(to - from + 1),
    };
    if (request.method === 'HEAD') {
      response.writeHead(206, head).end();
      return;
    }
    const outcome = await this.#fetch(entry, from, to);
    if (typeof outcome === 'number') {
      response.writeHead(outcome, CORS).end();
      return;
    }
    response.writeHead(206, head).end(outcome);
  }

  /** The bytes from `from` to `to` of the source, or the status to answer with. */
  async #fetch(entry: Entry, from: number, to: number): Promise<Uint8Array | number> {
    const deadline = Date.now() + this.#readTimeout;
    for (;;) {
      if (entry.failed) return 502;
      if (![...this.#streams.values()].includes(entry)) return 404;
      if (entry.needsUrl === 'refused') {
        if (!(await this.#waitForUrl(entry, deadline))) return 504;
        continue;
      }
      const answer = await fetch(entry.source.url, {
        headers: { ...entry.source.headers, Range: `bytes=${from}-${to}` },
      });
      if (answer.status === 403 || answer.status === 410) {
        await answer.body?.cancel();
        entry.needsUrl = 'refused';
        entry.onChange(stateOf(entry));
        continue;
      }
      if (
        answer.status !== 206 ||
        mediaRangeSize(
          answer.headers.get('content-range'),
          answer.headers.get('content-length'),
          from,
          {
            endInclusive: to,
            size: entry.source.size,
          },
        ) === undefined
      ) {
        await answer.body?.cancel();
        return 502;
      }
      const bytes = new Uint8Array(await answer.arrayBuffer());
      return bytes.length === to - from + 1 ? bytes : 502;
    }
  }

  /** Whether a new URL (or the end of the stream) came before `deadline`. */
  #waitForUrl(entry: Entry, deadline: number): Promise<boolean> {
    return new Promise((done) => {
      const timer = setTimeout(
        () => {
          entry.waiting.delete(woken);
          done(false);
        },
        Math.max(0, deadline - Date.now()),
      );
      const woken = () => {
        clearTimeout(timer);
        done(true);
      };
      entry.waiting.add(woken);
    });
  }
}
