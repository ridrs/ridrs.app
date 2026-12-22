// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HttpClient, HttpRequest, HttpResponse, PluginLogger } from '@ridrs/contracts';
import { localDate } from './dates.ts';

/**
 * The one way out to an external provider API (ADR 0078, ADR 0116): every request, read, write or
 * upload, goes through `request`. It paces them (at most 5 a second, writes a little wider), puts
 * writes in the same queue as loads, counts them by purpose, and on 429 stops: nothing is sent
 * until the time of `Retry-After` has passed, and nothing is ever retried by itself.
 */

/** Why a request is made; the counter groups by it. */
export type Purpose =
  | 'athlete'
  | 'events'
  | 'history'
  | 'library'
  | 'profile-write'
  | 'calendar-write'
  | 'history-write'
  | 'upload'
  | 'auth';

export interface Pacing {
  /** Time between two requests: 200 ms is 5 a second. */
  minIntervalMs: number;
  /** Time after a write before the next request. */
  writeSpacingMs: number;
}

/** The pacing of the app. Scenarios set it to zero; a unit test covers the real values. */
export const pacing: Pacing = { minIntervalMs: 200, writeSpacingMs: 250 };

/** The service said 429: nothing is sent before `retryAfterMs` has passed. */
export class RateLimited extends Error {
  constructor(
    readonly retryAfterMs: number,
    service = 'intervals.icu',
  ) {
    super(`${service} asks for ${Math.round(retryAfterMs / 1000)} s of rest`);
  }
}

export interface RequestCounts {
  readonly total: number;
  readonly byPurpose: Readonly<Partial<Record<Purpose, number>>>;
}

export interface GatewayOptions {
  readonly http: HttpClient;
  readonly now: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly logger: Pick<PluginLogger, 'info'>;
  readonly pacing?: Pacing;
  /** Shown in request logs and RateLimited messages. */
  readonly service?: string;
}

export interface Gateway {
  request(purpose: Purpose, request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse>;
  /** What was sent today (the local day of the last request). */
  counts(): RequestCounts;
}

const DEFAULT_RETRY_AFTER_MS = 60_000;
const WINDOW_MS = 15 * 60_000;

/** `Retry-After` is seconds, or an HTTP date. */
function retryAfter(headers: HttpResponse['headers'], now: number): number {
  const value = Object.entries(headers).find(([name]) => name.toLowerCase() === 'retry-after')?.[1];
  if (value === undefined) {
    return DEFAULT_RETRY_AFTER_MS;
  }
  if (/^\d+$/.test(value.trim())) {
    return Number(value) * 1000;
  }
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : DEFAULT_RETRY_AFTER_MS;
}

export function createGateway(options: GatewayOptions): Gateway {
  const { http, now, logger } = options;
  const service = options.service ?? 'intervals.icu';
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const pace = options.pacing ?? pacing;
  let tail: Promise<unknown> = Promise.resolve();
  let nextAt = 0;
  let blockedUntil = 0;
  let day = '';
  let dayTotal = 0;
  const byPurpose = new Map<Purpose, number>();
  const windows = new Map<string, number>();

  const count = (purpose: Purpose, at: number) => {
    const today = localDate(at);
    if (today !== day) {
      day = today;
      dayTotal = 0;
      byPurpose.clear();
      windows.clear();
    }
    const start = new Date(Math.floor(at / WINDOW_MS) * WINDOW_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    const window = `${today} ${pad(start.getHours())}:${pad(start.getMinutes())}`;
    dayTotal++;
    byPurpose.set(purpose, (byPurpose.get(purpose) ?? 0) + 1);
    const key = `${window}|${purpose}`;
    windows.set(key, (windows.get(key) ?? 0) + 1);
    logger.info({ purpose, window, count: windows.get(key), dayTotal }, `${service}: request`);
  };

  const send = async (
    purpose: Purpose,
    request: HttpRequest,
    signal?: AbortSignal,
  ): Promise<HttpResponse> => {
    if (now() < blockedUntil) {
      throw new RateLimited(blockedUntil - now(), service);
    }
    for (let wait = nextAt - now(); wait > 0; wait = nextAt - now()) {
      await sleep(wait);
    }
    signal?.throwIfAborted();
    count(purpose, now());
    const write = request.method !== 'GET';
    nextAt = now() + (write ? pace.writeSpacingMs : pace.minIntervalMs);
    const response = await requestUntilCancelled(http, request, signal);
    nextAt = now() + (write ? pace.writeSpacingMs : pace.minIntervalMs);
    if (response.status === 429) {
      const rest = retryAfter(response.headers, now());
      blockedUntil = now() + rest;
      throw new RateLimited(rest, service);
    }
    return response;
  };

  return {
    request(purpose, request, signal) {
      const result = tail.then(() => send(purpose, request, signal));
      tail = result.catch(() => undefined);
      return result;
    },
    counts: () => ({ total: dayTotal, byPurpose: Object.fromEntries(byPurpose) }),
  };
}

/** The transport may finish after disconnect. Always consume its eventual result. */
async function requestUntilCancelled(
  http: HttpClient,
  request: HttpRequest,
  signal?: AbortSignal,
): Promise<HttpResponse> {
  if (!signal) return http.request(request);
  signal.throwIfAborted();
  let cancel!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([http.request(request), cancelled]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
