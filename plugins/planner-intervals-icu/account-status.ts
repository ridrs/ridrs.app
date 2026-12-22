// SPDX-License-Identifier: AGPL-3.0-or-later

import { trainingAccountState } from '@ridrs/contracts';
import { setSources } from './cache.ts';
import { type Env, LABEL, SERVICE, TOKEN_KEY } from './model.ts';

/** The text of the account state for a token; the rider is asked to connect again. */
export async function rejectToken(env: Env): Promise<void> {
  await env.secrets.remove(TOKEN_KEY);
  env.ctx.state.set(trainingAccountState, SERVICE, {
    service: SERVICE,
    label: LABEL,
    state: 'failed',
    reason: 'token-rejected',
  });
}

/** The service asked for rest: what is shown stays, as the last copy, and the account says why. */
export function rateLimited(env: Env): void {
  const { ctx, held } = env;
  ctx.state.set(trainingAccountState, SERVICE, {
    service: SERVICE,
    label: LABEL,
    state: 'failed',
    reason: 'rate-limited',
    ...(held.cache?.athlete.name ? { athleteName: held.cache.athlete.name } : {}),
  });
  if (held.cache) {
    setSources(ctx, 'offline', held.cache);
  }
}
