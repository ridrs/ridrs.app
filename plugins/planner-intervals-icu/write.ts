// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HttpResponse } from '@ridrs/contracts';
import { type Purpose, RateLimited } from '@ridrs/remote-provider';
import { rateLimited, rejectToken } from './account-status.ts';
import { setSources } from './cache.ts';
import { type Env, SITE, TOKEN_KEY } from './model.ts';

type Sent =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly reason: 'read-only' | 'unreachable' };

/**
 * Sends one change to intervals.icu. A write is refused, not queued: when the service cannot be
 * reached or does not take it, the old data stays. A token without the scope (401 or 403) is
 * forgotten like on an upload (ADR 0064) and the rider connects again; what is shown stays, as
 * the last copy of the service and read only until then.
 */
export async function send(
  env: Env,
  purpose: Purpose,
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<Sent> {
  const { ctx, gateway, secrets, held } = env;
  const token = await secrets.get(TOKEN_KEY).catch(() => undefined);
  if (!token) {
    return { ok: false, reason: 'unreachable' };
  }
  let response: HttpResponse;
  try {
    response = await gateway.request(purpose, {
      method,
      url: `${SITE}${path}`,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error instanceof RateLimited) {
      rateLimited(env);
    }
    return { ok: false, reason: 'unreachable' };
  }
  if (response.status === 401 || response.status === 403) {
    await rejectToken(env);
    if (held.cache) {
      setSources(ctx, 'offline', held.cache, false);
    }
    return { ok: false, reason: 'read-only' };
  }
  if (response.status < 200 || response.status >= 300) {
    ctx.logger.warn({ status: response.status, path }, 'intervals.icu: the change was rejected');
    return { ok: false, reason: 'unreachable' };
  }
  let answer: unknown;
  try {
    answer = response.body === '' ? undefined : JSON.parse(response.body);
  } catch {
    answer = undefined;
  }
  return { ok: true, body: answer };
}
