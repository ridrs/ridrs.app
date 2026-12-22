// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  authBrowserSignInCapability,
  type HttpResponse,
  RidrsError,
  type TrainingAccount,
  trainingAccountState,
} from '@ridrs/contracts';
import {
  codeChallenge,
  type Mailbox,
  mailboxConfig,
  RateLimited,
  randomUnreserved,
} from '@ridrs/remote-provider';
import { setSources } from './cache.ts';
import { loadResources } from './load.ts';
import type { accountMailbox } from './mailbox.ts';
import {
  CACHE_FILE,
  CALLBACK_PATH,
  CLIENT_ID,
  type Env,
  LABEL,
  RELAY_CALLBACK_PATH,
  SCOPES,
  SERVICE,
  SITE,
  TOKEN_KEY,
} from './model.ts';

export async function connect(env: Env, updates: ReturnType<typeof accountMailbox>) {
  const { ctx, gateway, secrets, files, held } = env;
  const { mailbox, socket, pickUp, syncSocket } = updates;
  const signIn = ctx.capabilities.get(authBrowserSignInCapability);
  const account = (state: TrainingAccount['state'], extra: Partial<TrainingAccount> = {}) =>
    ctx.state.set(trainingAccountState, SERVICE, {
      service: SERVICE,
      label: LABEL,
      state,
      ...extra,
    });
  const now = ctx.clock.now();
  account('connecting');
  const verifier = randomUnreserved(64);
  const state = randomUnreserved(32);
  const challenge = await codeChallenge(verifier);
  if (ctx.signal.aborted) return;
  let callback: URL;
  /** The sign-in answered through the relay's page, which waits for the report below. */
  let viaRelay = false;
  const relayUri = `${mailboxConfig.baseUrl}${RELAY_CALLBACK_PATH}`;
  /** Best effort and not awaited: the report never fails or delays the connect. */
  const report = (ok: boolean) => {
    if (viaRelay) {
      void mailbox.reportSignIn(state, ok);
    }
  };
  try {
    const result = await signIn.signIn({
      callbackPath: CALLBACK_PATH,
      // With deep links the relay's page bounces the answer to the app; else the loopback (ADR 0079).
      ...(signIn.deepLink ? { relayRedirectUri: relayUri } : {}),
      authorizationUrl: (redirectUri) => {
        const url = new URL('/oauth/authorize', SITE);
        url.search = new URLSearchParams({
          client_id: CLIENT_ID,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: SCOPES,
          state,
          code_challenge: challenge,
          code_challenge_method: 'S256',
        }).toString();
        return url.toString();
      },
    });
    callback = new URL(result.callbackUrl);
    viaRelay = result.redirectUri === relayUri;
  } catch (error) {
    const cancelled = error instanceof RidrsError && error.code === 'sign-in-cancelled';
    if (!cancelled) {
      ctx.logger.warn({ error }, 'intervals.icu: sign-in failed');
    }
    account('failed', { reason: cancelled ? 'sign-in-cancelled' : 'sign-in-rejected' });
    return;
  }
  if (ctx.signal.aborted) return;
  const code = callback.searchParams.get('code');
  if (callback.searchParams.get('state') !== state) {
    ctx.logger.warn('intervals.icu: the sign-in answered with a different state');
    account('failed', { reason: 'sign-in-rejected' });
    return;
  }
  if (callback.searchParams.get('error') === 'access_denied' || !code) {
    account('failed', { reason: 'sign-in-cancelled' });
    return;
  }
  let response: HttpResponse;
  try {
    response = await gateway.request('auth', {
      method: 'POST',
      url: `${SITE}/api/oauth/token`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        code,
        code_verifier: verifier,
      }).toString(),
    });
  } catch (error) {
    report(false);
    account('failed', { reason: error instanceof RateLimited ? 'rate-limited' : 'unreachable' });
    return;
  }
  const token = response.status === 200 ? accessToken(response.body) : undefined;
  if (!token) {
    report(false);
    ctx.logger.warn({ status: response.status }, 'intervals.icu: the code exchange failed');
    account('failed', { reason: 'sign-in-rejected' });
    return;
  }
  await files.remove(CACHE_FILE).catch(() => undefined);
  await secrets.set(TOKEN_KEY, token);
  // The relay learns the athlete from the token, once, over TLS, and keeps the public keys.
  socket?.stop();
  await mailbox.register(token).catch(() => false);
  // The token is exchanged and kept; whether the registration worked does not decide this.
  report(true);
  // A new connection reads everything it shows again.
  held.cache = undefined;
  await loadResources(env, ['athlete', 'events'], now);
  await pickUp();
  await syncSocket();
}
export async function disconnect(env: Env, mailbox: Mailbox) {
  const { ctx, gateway, secrets, files } = env;
  const account = (state: TrainingAccount['state'], extra: Partial<TrainingAccount> = {}) =>
    ctx.state.set(trainingAccountState, SERVICE, {
      service: SERVICE,
      label: LABEL,
      state,
      ...extra,
    });
  const token = await secrets.get(TOKEN_KEY).catch(() => undefined);
  if (token) {
    // Best effort: offline, or while rate limited, the token is still forgotten here.
    await gateway
      .request('auth', {
        method: 'DELETE',
        url: `${SITE}/api/v1/disconnect-app`,
        headers: { authorization: `Bearer ${token}` },
      })
      .catch(() => undefined);
  }
  await mailbox.disconnect().catch(() => undefined);
  await secrets.remove(TOKEN_KEY);
  await files.remove(CACHE_FILE).catch(() => undefined);
  account('disconnected');
  setSources(ctx, 'unavailable');
}
function accessToken(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    const token = (parsed as { access_token?: unknown }).access_token;
    return typeof token === 'string' && token !== '' ? token : undefined;
  } catch {
    return undefined;
  }
}
