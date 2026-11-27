// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AppFiles,
  type AthleteProfile,
  athleteProfileSchema,
  athleteProfileState,
  athleteProfileUpdateService,
  authBrowserSignInCapability,
  type BrowserSignIn,
  type DataSourceStatus,
  type DataWriteResult,
  definePlugin,
  type HttpRequest,
  type HttpResponse,
  linkIdOf,
  netHttpCapability,
  type PluginContext,
  RidrsError,
  type Secrets,
  storageAppFilesCapability,
  storageSecretsCapability,
  type TrainingAccount,
  trainingAccountState,
  trainingConnectService,
  trainingDisconnectService,
  type TrainingUpload,
  trainingUploadService,
  trainingUploadState,
  uploadKey,
} from '@ridrs/contracts';
import {
  createGateway,
  createMailbox,
  type Gateway,
  mailboxConfig,
  type Purpose,
  RateLimited,
  randomUnreserved,
} from '@ridrs/remote-provider';
import {
  parseTokens,
  type StravaTokens,
  scopesOf,
  toAthlete,
  tokensOf,
  uploadProgressOf,
} from './strava.ts';

/**
 * The public id of the Strava API application of ridrs (ADR 0116): configuration, not a secret.
 * The secret lives on the relay alone. It is the `STRAVA_CLIENT_ID` of `web/wrangler.toml`.
 */
const CLIENT_ID = '301316';
/** What ridrs asks Strava for; the athlete may uncheck some, and the granted ones are kept. */
const SCOPES = 'read,profile:read_all,profile:write,activity:read_all,activity:write';
const SITE = 'https://www.strava.com';
const CALLBACK_PATH = '/oauth/callback';
/** The redirect URI of the relay: it bounces to `ridrs://oauth/strava`. */
const RELAY_CALLBACK_PATH = '/strava/oauth/callback';
const TOKENS_KEY = 'strava.tokens';
const CACHE_FILE = 'training/strava-cache.json';
const SERVICE = 'strava';
const LABEL = 'Strava';
/** An access token this close to its end is refreshed before it is used. */
const REFRESH_MARGIN_SECONDS = 5 * 60;
/** How long the athlete read stays valid (ADR 0078): Strava allows 100 requests per 15 minutes. */
const ATHLETE_VALIDITY_MS = 60 * 60_000;
/** Strava's own name for the one field of the profile it lets an app write. */
const WRITABLE_FIELDS = ['weight'] as const;

/**
 * How an upload is followed while Strava processes the file (wall-clock time of I/O): Strava
 * takes a few seconds. Tests make it fast.
 */
export const uploadPolling = { intervalMs: 2_000, attempts: 30 };

/** The service, or the relay, refused the tokens: the rider connects again. */
class TokenRejected extends Error {}
/** No tokens are kept: nothing is connected. */
class NotConnected extends Error {}

/** What is kept for a start without network. */
interface Cache {
  readonly fetchedAt: number;
  readonly athlete: AthleteProfile;
}

interface Env {
  readonly ctx: PluginContext;
  readonly gateway: Gateway;
  readonly secrets: Secrets;
  readonly files: AppFiles;
  /** What is shown, and kept: none before the first load. */
  cache?: Cache;
  /** The tokens as read from the secret store; read once, then kept beside it. */
  tokens?: StravaTokens | null;
  /** The refresh on its way: every request that needs a fresh token waits for the same one. */
  refreshing?: Promise<StravaTokens>;
}

const wallSeconds = () => Math.floor(Date.now() / 1000);

/**
 * The rider's Strava account (ADR 0116): their athlete profile with the zones, the weight Strava
 * lets an app change, and finished rides uploaded. Strava has no public client: the code and the
 * refresh token go through the relay of ridrs, which adds the client secret and keeps nothing.
 * The tokens live in `storage.secrets` alone; the account, the profile and every upload are app
 * state beside the bus (ADR 0068), under the key `strava`. Every request goes through the
 * gateway (ADR 0078).
 */
export default definePlugin({
  start(ctx) {
    const http = ctx.capabilities.get(netHttpCapability);
    const secrets = ctx.capabilities.get(storageSecretsCapability);
    const files = ctx.capabilities.get(storageAppFilesCapability);
    const signIn = ctx.capabilities.get(authBrowserSignInCapability);
    // Pacing, token expiry and the rest `Retry-After` asks for are wall-clock time of I/O, not
    // simulation time; no ride depends on them.
    const gateway = createGateway({ http, now: () => Date.now(), logger: ctx.logger });
    const env: Env = { ctx, gateway, secrets, files };
    // Only for the report of a sign-in through the relay's page (ADR 0079).
    const mailbox = createMailbox({
      http,
      secrets,
      files,
      logger: ctx.logger,
      nowSeconds: wallSeconds,
      provider: 'strava',
      secretPrefix: 'strava-mailbox',
      stateFile: 'training/strava-mailbox-state.json',
    });
    let busy = false;

    setSource(env, 'loading');

    /** Runs one piece of work at a time; a request during it is dropped, like a second press. */
    const run = (work: () => Promise<void>) => {
      if (busy) {
        return;
      }
      busy = true;
      work()
        .catch((error: unknown) => ctx.logger.error({ error }, 'Strava: unexpected failure'))
        .finally(() => {
          busy = false;
        });
    };

    ctx.services.provide(trainingConnectService, () => {
      if (busy) {
        return {};
      }
      account(env, 'connecting');
      run(() => connect(env, signIn, mailbox));
      return {};
    });

    ctx.services.provide(trainingDisconnectService, () => {
      // Not queued behind a running sign-in or load: the rider wants out now.
      void disconnect(env).catch((error: unknown) => ctx.logger.error({ error }, 'Strava: disconnecting failed'));
      return {};
    });

    ctx.services.provide(trainingUploadService, ({ sessionId, file }) => {
      ctx.state.set(trainingUploadState, uploadKey(SERVICE, sessionId), {
        service: SERVICE,
        sessionId,
        state: 'uploading',
      });
      void uploadActivity(env, sessionId, file).catch((error: unknown) =>
        ctx.logger.error({ error }, 'Strava: unexpected failure of an upload'),
      );
      return {};
    });

    ctx.services.provide(athleteProfileUpdateService, ({ key: _key, ...change }) => writeProfile(env, change));

    run(() => startUp(env));
  },
});

function account(env: Env, state: TrainingAccount['state'], extra: Partial<TrainingAccount> = {}): void {
  env.ctx.state.set(trainingAccountState, SERVICE, { service: SERVICE, label: LABEL, state, ...extra });
}

/** The tokens kept, read from the secret store the first time. */
async function storedTokens(env: Env): Promise<StravaTokens | undefined> {
  if (env.tokens === undefined) {
    try {
      env.tokens = parseTokens(await env.secrets.get(TOKENS_KEY)) ?? null;
    } catch (error) {
      env.ctx.logger.warn({ error }, 'Strava: the secret store could not be read');
      return undefined;
    }
  }
  return env.tokens ?? undefined;
}

async function keepTokens(env: Env, tokens: StravaTokens): Promise<void> {
  await env.secrets.set(TOKENS_KEY, JSON.stringify(tokens));
  env.tokens = tokens;
}

async function forgetTokens(env: Env): Promise<void> {
  env.tokens = null;
  await env.secrets.remove(TOKENS_KEY);
}

const hasScope = (tokens: StravaTokens | undefined, scope: string) => tokens?.scopes.includes(scope) ?? false;

/**
 * Refreshes the access token through the relay, once however many requests wait for it. A refused
 * refresh token is a `TokenRejected`; anything else leaves the tokens as they are.
 */
function refresh(env: Env, tokens: StravaTokens): Promise<StravaTokens> {
  env.refreshing ??= (async () => {
    const response = await env.gateway.request('auth', {
      method: 'POST',
      url: `${mailboxConfig.baseUrl}/strava/oauth/refresh`,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ refresh_token: tokens.refreshToken }),
    });
    if (response.status === 400 || response.status === 401) {
      throw new TokenRejected();
    }
    const fresh = response.status === 200 ? tokensOf(response.body, tokens.scopes) : undefined;
    if (!fresh) {
      throw new Error(`The relay answered ${response.status} to the refresh`);
    }
    await keepTokens(env, fresh);
    return fresh;
  })().finally(() => {
    env.refreshing = undefined;
  });
  return env.refreshing;
}

/**
 * A request to Strava with a valid access token: refreshed first when it ends within five minutes,
 * and once more when Strava answers 401 all the same.
 */
async function api(env: Env, purpose: Purpose, request: Omit<HttpRequest, 'headers'> & { readonly headers?: Record<string, string> }): Promise<HttpResponse> {
  let tokens = await storedTokens(env);
  if (!tokens) {
    throw new NotConnected();
  }
  if (tokens.expiresAt - REFRESH_MARGIN_SECONDS <= wallSeconds()) {
    tokens = await refresh(env, tokens);
  }
  const send = (accessToken: string) =>
    env.gateway.request(purpose, {
      ...request,
      headers: { accept: 'application/json', ...request.headers, authorization: `Bearer ${accessToken}` },
    });
  const response = await send(tokens.accessToken);
  if (response.status !== 401) {
    return response;
  }
  const again = await send((await refresh(env, tokens)).accessToken);
  if (again.status === 401) {
    throw new TokenRejected();
  }
  return again;
}

/** The tokens are no longer accepted: they are forgotten, and the rider is asked to connect again. */
async function rejectTokens(env: Env): Promise<void> {
  await forgetTokens(env);
  env.cache = undefined;
  account(env, 'failed', { reason: 'token-rejected' });
  setSource(env, 'unavailable');
}

/** At start: the cache is shown at once; the athlete is read again when it is an hour old. */
async function startUp(env: Env): Promise<void> {
  const tokens = await storedTokens(env);
  if (!tokens) {
    account(env, 'disconnected');
    setSource(env, 'unavailable');
    return;
  }
  const cached = await readCache(env.files);
  if (cached) {
    env.cache = cached;
    account(env, 'connected', cached.athlete.name ? { athleteName: cached.athlete.name } : {});
    setSource(env, 'ready', cached);
  }
  const now = env.ctx.clock.now();
  if (!cached || now - cached.fetchedAt >= ATHLETE_VALIDITY_MS || now < cached.fetchedAt) {
    await loadAthlete(env);
  }
}

/**
 * Signs in on Strava's page in the system browser and exchanges the code through the relay. The
 * `state` is checked; the scopes the athlete granted are kept with the tokens.
 */
async function connect(
  env: Env,
  signIn: BrowserSignIn,
  mailbox: { reportSignIn(state: string, ok: boolean): Promise<void> },
): Promise<void> {
  const { ctx, gateway } = env;
  const state = randomUnreserved(32);
  const relayUri = `${mailboxConfig.baseUrl}${RELAY_CALLBACK_PATH}`;
  let callback: URL;
  let viaRelay = false;
  /** Best effort and not awaited: the report never fails or delays the connect. */
  const report = (ok: boolean) => {
    if (viaRelay) {
      void mailbox.reportSignIn(state, ok);
    }
  };
  try {
    const result = await signIn.signIn({
      callbackPath: CALLBACK_PATH,
      ...(signIn.deepLink ? { relayRedirectUri: relayUri } : {}),
      authorizationUrl: (redirectUri) => {
        const url = new URL('/oauth/authorize', SITE);
        url.search = new URLSearchParams({
          client_id: CLIENT_ID,
          redirect_uri: redirectUri,
          response_type: 'code',
          approval_prompt: 'auto',
          scope: SCOPES,
          state,
        }).toString();
        return url.toString();
      },
    });
    callback = new URL(result.callbackUrl);
    viaRelay = result.redirectUri === relayUri;
  } catch (error) {
    const cancelled = error instanceof RidrsError && error.code === 'sign-in-cancelled';
    if (!cancelled) {
      ctx.logger.warn({ error }, 'Strava: sign-in failed');
    }
    account(env, 'failed', { reason: cancelled ? 'sign-in-cancelled' : 'sign-in-rejected' });
    return;
  }
  if (callback.searchParams.get('state') !== state) {
    ctx.logger.warn('Strava: the sign-in answered with a different state');
    account(env, 'failed', { reason: 'sign-in-rejected' });
    return;
  }
  const code = callback.searchParams.get('code');
  if (callback.searchParams.get('error') === 'access_denied' || !code) {
    report(false);
    account(env, 'failed', { reason: 'sign-in-cancelled' });
    return;
  }
  let response: HttpResponse;
  try {
    response = await gateway.request('auth', {
      method: 'POST',
      url: `${mailboxConfig.baseUrl}/strava/oauth/token`,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ code }),
    });
  } catch (error) {
    report(false);
    account(env, 'failed', { reason: error instanceof RateLimited ? 'rate-limited' : 'unreachable' });
    return;
  }
  const tokens = response.status === 200 ? tokensOf(response.body, scopesOf(callback.searchParams.get('scope'))) : undefined;
  if (!tokens) {
    report(false);
    ctx.logger.warn({ status: response.status }, 'Strava: the code exchange failed');
    account(env, 'failed', { reason: 'sign-in-rejected' });
    return;
  }
  await keepTokens(env, tokens);
  report(true);
  // A new connection reads what it shows again.
  env.cache = undefined;
  await loadAthlete(env);
}

/** Revokes the token at Strava (best effort) and forgets the tokens and the cache. */
async function disconnect(env: Env): Promise<void> {
  if (await storedTokens(env)) {
    await api(env, 'auth', { method: 'POST', url: `${SITE}/oauth/deauthorize` }).catch(() => undefined);
  }
  await forgetTokens(env);
  await env.files.remove(CACHE_FILE).catch(() => undefined);
  env.cache = undefined;
  account(env, 'disconnected');
  setSource(env, 'unavailable');
}

/**
 * Reads the athlete and, with `profile:read_all`, the zones. Offline, the cache stands in, marked
 * `offline`; rate limited, the same, and the account says so.
 */
async function loadAthlete(env: Env): Promise<void> {
  const { ctx } = env;
  try {
    const athleteResponse = await api(env, 'athlete', { method: 'GET', url: `${SITE}/api/v3/athlete` });
    if (athleteResponse.status !== 200) {
      throw new Error(`Strava answered ${athleteResponse.status} for the athlete`);
    }
    let zones: unknown;
    if (hasScope(await storedTokens(env), 'profile:read_all')) {
      const zonesResponse = await api(env, 'athlete', { method: 'GET', url: `${SITE}/api/v3/athlete/zones` });
      if (zonesResponse.status === 200) {
        zones = JSON.parse(zonesResponse.body);
      } else if (zonesResponse.status !== 403) {
        throw new Error(`Strava answered ${zonesResponse.status} for the zones`);
      }
    }
    const athlete = toAthlete(JSON.parse(athleteResponse.body), zones);
    await keep(env, { fetchedAt: ctx.clock.now(), athlete });
    account(env, 'connected', athlete.name ? { athleteName: athlete.name } : {});
  } catch (error) {
    if (error instanceof NotConnected) {
      return;
    }
    if (error instanceof TokenRejected) {
      await rejectTokens(env);
      return;
    }
    const cached = env.cache ?? (await readCache(env.files));
    if (error instanceof RateLimited) {
      ctx.logger.warn({ retryAfterMs: error.retryAfterMs }, 'Strava: rate limited, nothing more is sent for now');
      account(env, 'failed', { reason: 'rate-limited', ...(cached?.athlete.name ? { athleteName: cached.athlete.name } : {}) });
    } else {
      ctx.logger.warn({ error }, 'Strava: the athlete could not be loaded');
      if (cached) {
        account(env, 'connected', cached.athlete.name ? { athleteName: cached.athlete.name } : {});
      } else {
        account(env, 'failed', { reason: 'unreachable' });
      }
    }
    env.cache = cached;
    setSource(env, cached ? 'offline' : 'unavailable', cached);
  }
}

/** Shows what was read or written, and keeps it for a start without network. */
async function keep(env: Env, cache: Cache): Promise<void> {
  env.cache = cache;
  setSource(env, 'ready', cache);
  await env.files
    .write(CACHE_FILE, new TextEncoder().encode(JSON.stringify(cache)))
    .catch((error: unknown) => env.ctx.logger.warn({ error }, 'Strava: athlete not cached'));
}

/**
 * The athlete profile of Strava. It is writable with the scope `profile:write`, and then only its
 * weight: Strava has no endpoint for the FTP, the maximum heart rate or the zones.
 */
function setSource(env: Env, status: DataSourceStatus, loaded?: Cache): void {
  const writable =
    (status === 'ready' || status === 'offline') && env.tokens ? hasScope(env.tokens, 'profile:write') : false;
  env.ctx.state.set(athleteProfileState, SERVICE, {
    provider: SERVICE,
    label: LABEL,
    status,
    writable,
    ...(writable ? { writableFields: [...WRITABLE_FIELDS] } : {}),
    // Behind an external API: a page collects changes in a draft (ADR 0078).
    remote: true,
    ...(loaded ? { fetchedAt: loaded.fetchedAt, data: loaded.athlete } : {}),
  });
}

/**
 * Writes a change of the profile: the weight with `PUT /api/v3/athlete`. A change of any other
 * field is refused as read only, and nothing is sent; a weight the profile already has is not sent
 * either (ADR 0078).
 */
async function writeProfile(env: Env, asked: Omit<AthleteProfile, 'name'>): Promise<DataWriteResult> {
  const current = env.cache?.athlete;
  const differs = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  const changed = (Object.keys(asked) as (keyof typeof asked)[]).filter(
    (field) => asked[field] !== undefined && differs(asked[field], current?.[field]),
  );
  if (changed.length === 0) {
    return { ok: true };
  }
  const tokens = await storedTokens(env);
  if (!hasScope(tokens, 'profile:write') || changed.some((field) => field !== 'weight')) {
    return { ok: false, reason: 'read-only' };
  }
  const weight = asked.weight as number;
  let response: HttpResponse;
  try {
    response = await api(env, 'profile-write', {
      method: 'PUT',
      url: `${SITE}/api/v3/athlete`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ weight: String(weight) }).toString(),
    });
  } catch (error) {
    if (error instanceof TokenRejected) {
      await rejectTokens(env);
      return { ok: false, reason: 'read-only' };
    }
    return { ok: false, reason: 'unreachable' };
  }
  if (response.status === 403) {
    return { ok: false, reason: 'read-only' };
  }
  if (response.status !== 200) {
    env.ctx.logger.warn({ status: response.status }, 'Strava: the weight was rejected');
    return { ok: false, reason: 'unreachable' };
  }
  if (env.cache) {
    await keep(env, { ...env.cache, athlete: { ...env.cache.athlete, weight } });
  }
  return { ok: true };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Uploads a ride's FIT file (`POST /api/v3/uploads`) and follows Strava's processing until the
 * activity is there. The session id goes along as `external_id`; a file Strava already has is a
 * duplicate, which counts as uploaded, so Try again never makes a second activity.
 */
async function uploadActivity(env: Env, sessionId: string, file: string): Promise<void> {
  const { ctx, files } = env;
  const upload = (state: TrainingUpload['state'], reason?: TrainingUpload['reason']) =>
    ctx.state.set(trainingUploadState, uploadKey(SERVICE, sessionId), {
      service: SERVICE,
      sessionId,
      state,
      ...(reason ? { reason } : {}),
    });

  const tokens = await storedTokens(env);
  if (!tokens) {
    upload('failed', 'not-connected');
    return;
  }
  if (!hasScope(tokens, 'activity:write')) {
    // Connecting again asks for the scope.
    upload('failed', 'token-rejected');
    return;
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await files.read(file));
  } catch (error) {
    ctx.logger.warn({ error, file }, 'Strava: the FIT file could not be read');
    upload('failed', 'rejected');
    return;
  }
  const form = new FormData();
  form.append('file', new File([bytes], file.slice(file.lastIndexOf('/') + 1), { type: 'application/octet-stream' }));
  form.append('data_type', 'fit');
  // The relay's links name a ride by this form of the session id (ADR 0079).
  form.append('external_id', linkIdOf(sessionId));
  form.append('trainer', '1');
  form.append('sport_type', 'VirtualRide');
  // The platform encodes the multipart body and its boundary.
  const encoded = new Request(SITE, { method: 'POST', body: form });
  const body = new Uint8Array(await encoded.arrayBuffer());

  const failed = async (error: unknown) => {
    if (error instanceof TokenRejected) {
      await rejectTokens(env);
      upload('failed', 'token-rejected');
      return;
    }
    if (error instanceof NotConnected) {
      upload('failed', 'not-connected');
      return;
    }
    upload('failed', 'unreachable');
  };

  let response: HttpResponse;
  try {
    response = await api(env, 'upload', {
      method: 'POST',
      url: `${SITE}/api/v3/uploads`,
      headers: { 'content-type': encoded.headers.get('content-type') ?? 'multipart/form-data' },
      body,
    });
  } catch (error) {
    await failed(error);
    return;
  }
  if (response.status === 403) {
    upload('failed', 'token-rejected');
    return;
  }
  let progress = response.status === 200 || response.status === 201 ? uploadProgressOf(response.body) : undefined;
  for (let attempt = 0; progress?.state === 'processing' && attempt < uploadPolling.attempts; attempt += 1) {
    await pause(uploadPolling.intervalMs);
    try {
      const polled = await api(env, 'upload', { method: 'GET', url: `${SITE}/api/v3/uploads/${progress.id}` });
      progress = polled.status === 200 ? uploadProgressOf(polled.body) : progress;
    } catch (error) {
      await failed(error);
      return;
    }
  }
  if (progress?.state === 'done') {
    upload('uploaded');
    return;
  }
  if (progress?.state === 'processing') {
    // Still processing: Try again uploads once more, which Strava answers as a duplicate.
    upload('failed', 'unreachable');
    return;
  }
  ctx.logger.warn(
    { status: response.status, error: progress?.state === 'failed' ? progress.error : undefined },
    'Strava: the upload was rejected',
  );
  upload('failed', 'rejected');
}

/** The last athlete read, if it can be read. */
async function readCache(files: AppFiles): Promise<Cache | undefined> {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await files.read(CACHE_FILE))) as {
      fetchedAt?: unknown;
      athlete?: unknown;
    };
    const athlete = athleteProfileSchema.safeParse(parsed.athlete);
    return athlete.success && typeof parsed.fetchedAt === 'number'
      ? { fetchedAt: parsed.fetchedAt, athlete: athlete.data }
      : undefined;
  } catch {
    return undefined;
  }
}
