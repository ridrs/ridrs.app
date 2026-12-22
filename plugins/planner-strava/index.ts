// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AppFiles,
  type AthleteProfile,
  athleteProfileSchema,
  athleteProfileState,
  athleteProfileUpdateService,
  authBrowserSignInCapability,
  type BrowserSignIn,
  type CompletedWorkout,
  completedWorkoutSchema,
  type DataSourceStatus,
  type DataWriteResult,
  definePlugin,
  type HttpRequest,
  type HttpResponse,
  linkIdOf,
  RidrsError,
  TRAINING_RANGE_MAX_DAYS,
  type TrainingAccount,
  type TrainingUpload,
  trainingAccountState,
  trainingConnectService,
  trainingDisconnectService,
  trainingHistoryState,
  trainingRangeLoadService,
  trainingUploadService,
  trainingUploadState,
  uploadKey,
} from '@ridrs/contracts';
import {
  type AccountSession,
  accountSessions,
  createMailbox,
  holds,
  isSpanFresh,
  localDate,
  type Mailbox,
  mailboxConfig,
  mergeDays,
  type Purpose,
  RateLimited,
  type ReadSpan,
  randomUnreserved,
  spanDays,
  startUpload,
  withSpan,
} from '@ridrs/remote-provider';
import {
  interpretEvents,
  parseTokens,
  type StravaTokens,
  scopesOf,
  toActivities,
  toAthlete,
  tokensOf,
  type UploadProgress,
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
/** How long the rides read stay valid (ADR 0078, ADR 0116). */
const HISTORY_VALIDITY_MS = 15 * 60_000;
/** How many days of rides a start reads: the last 13 days and today. */
const HISTORY_DAYS = 14;
/** Strava's largest page of activities, and how many pages one read follows at most. */
const PER_PAGE = 100;
const MAX_PAGES = 10;
/** The rides a start reads. */
const historyWindow = (now: number) => ({
  oldest: localDate(now, -(HISTORY_DAYS - 1)),
  newest: localDate(now),
});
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
  /** When the athlete was read. */
  readonly fetchedAt: number;
  readonly athlete: AthleteProfile;
  /** The cycling activities of the last days and of the spans read; none before the first read. */
  readonly history?: CompletedWorkout[];
  /** When the last days were read; none when the mailbox said they changed. */
  readonly historyAt?: number;
  /** The spans the large calendar asked for, with when each was read (ADR 0088). */
  readonly spans?: readonly ReadSpan[];
}

/** A span of the rider's local dates, both ends included. */
interface Span {
  readonly oldest: string;
  readonly newest: string;
}

interface Env extends AccountSession {
  readonly pendingUploads: Map<string, string>;
  readonly uncertain: Set<string>;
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
 * lets an app change, the cycling activities done, and finished rides uploaded. Strava has no
 * public client: the code and the refresh token go through the relay of ridrs, which adds the
 * client secret and keeps nothing. The tokens live in `storage.secrets` alone; the account, the
 * profile, the rides and every upload are app state beside the bus (ADR 0068), under the key
 * `strava`. Strava's webhook reaches the app through the relay's mailbox: a changed activity makes
 * the rides stale, a deauthorization forgets the account. Every request goes through the gateway
 * (ADR 0078).
 */
export default definePlugin({
  start(ctx) {
    const begin = accountSessions(ctx, SERVICE);
    const signIn = ctx.capabilities.get(authBrowserSignInCapability);
    function open() {
      const env: Env = { ...begin(), pendingUploads: new Map(), uncertain: new Set() };
      const { http, files, secrets } = env;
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

      const readingSpans = new Set<string>();
      let tail = Promise.resolve();
      const serial = (work: () => Promise<void>) => {
        tail = tail
          .then(() => (env.ctx.signal.aborted ? undefined : work()))
          .catch((error: unknown) => {
            if (!env.ctx.signal.aborted) ctx.logger.error({ error }, 'Strava: unexpected failure');
          });
        return tail;
      };
      const pickUp = () =>
        pickUpMailbox(env, mailbox, () => {
          if (env.ctx.signal.aborted) return Promise.resolve();
          // Remote deauthorization retires in-flight uploads just like local disconnect.
          current = open();
          return forgetAccount(current.env, current.mailbox);
        });
      return { env, mailbox, pickUp, readingSpans, serial };
    }
    let current = open();
    let disconnecting: Promise<void> | undefined;
    ctx.services.provide(trainingConnectService, () => {
      const login = () => {
        if (
          ctx.signal.aborted ||
          ctx.state.get(trainingAccountState, SERVICE)?.state === 'connecting'
        )
          return;
        current = open();
        const { env, mailbox, pickUp, serial } = current;
        setSource(env, 'loading');
        account(env, 'connecting');
        void serial(() => connect(env, signIn, mailbox, pickUp));
      };
      if (disconnecting) void disconnecting.then(login);
      else login();
      return {};
    });
    ctx.services.provide(trainingDisconnectService, () => {
      if (disconnecting) return {};
      current = open();
      disconnecting = disconnect(current.env, current.mailbox)
        .catch((error: unknown) => ctx.logger.error({ error }, 'Strava: disconnecting failed'))
        .finally(() => {
          disconnecting = undefined;
        });
      return {};
    });
    ctx.services.provide(trainingUploadService, ({ sessionId, file, name }) => {
      const { env } = current;
      startUpload(env.ctx, SERVICE, sessionId, () => uploadActivity(env, sessionId, file, name));
      return {};
    });
    ctx.services.provide(athleteProfileUpdateService, ({ key: _key, ...change }) =>
      writeProfile(current.env, change),
    );

    // The large calendar asks for the weeks of the month it shows (ADR 0088): read unless a span
    // read in the last 15 minutes holds them, or the same span is already on its way.
    ctx.services.provide(trainingRangeLoadService, ({ oldest, newest }) => {
      if (spanDays(oldest, newest) > TRAINING_RANGE_MAX_DAYS) {
        throw new Error(
          `At most ${TRAINING_RANGE_MAX_DAYS} days are read at once, not ${oldest} to ${newest}`,
        );
      }
      const { env, serial, readingSpans } = current;
      const key = `${oldest}|${newest}`;
      const fresh = isSpanFresh(
        env.cache?.spans ?? [],
        oldest,
        newest,
        ctx.clock.now(),
        HISTORY_VALIDITY_MS,
      );
      if (!fresh && !readingSpans.has(key)) {
        readingSpans.add(key);
        void serial(() => loadHistory(env, { oldest, newest }, true)).finally(() =>
          readingSpans.delete(key),
        );
      }
      return {};
    });

    const { env, serial, pickUp } = current;
    setSource(env, 'loading');
    void serial(() => startUp(env, pickUp));
  },
});

function account(
  env: Env,
  state: TrainingAccount['state'],
  extra: Partial<TrainingAccount> = {},
): void {
  env.ctx.state.set(trainingAccountState, SERVICE, {
    service: SERVICE,
    label: LABEL,
    state,
    ...extra,
  });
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

const hasScope = (tokens: StravaTokens | undefined, scope: string) =>
  tokens?.scopes.includes(scope) ?? false;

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
async function api(
  env: Env,
  purpose: Purpose,
  request: Omit<HttpRequest, 'headers'> & { readonly headers?: Record<string, string> },
): Promise<HttpResponse> {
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
      headers: {
        accept: 'application/json',
        ...request.headers,
        authorization: `Bearer ${accessToken}`,
      },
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

const isStale = (at: number | undefined, now: number, validMs: number) =>
  at === undefined || now - at >= validMs || now < at;

/**
 * At start: the cache is shown at once, and the mailbox is picked up. The athlete is read again
 * when it is an hour old, the rides when they are 15 minutes old or the mailbox said they changed.
 */
async function startUp(env: Env, pickUp: () => Promise<void>): Promise<void> {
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
  // A deauthorization in the mailbox forgets the tokens: nothing is read then.
  await pickUp();
  if (env.ctx.signal.aborted || !(await storedTokens(env))) {
    return;
  }
  const now = env.ctx.clock.now();
  if (!env.cache || isStale(env.cache.fetchedAt, now, ATHLETE_VALIDITY_MS)) {
    await loadAthlete(env);
  }
  if (isStale(env.cache?.historyAt, now, HISTORY_VALIDITY_MS)) {
    await loadHistory(env, historyWindow(now), false);
  }
}

/**
 * Fetches what the relay holds for this device, applies it and acknowledges it (ADR 0079, ADR
 * 0116). A changed activity makes the rides stale; a deauthorization forgets the account. Silent
 * when the device is not registered or the relay cannot be reached.
 */
async function pickUpMailbox(
  env: Env,
  mailbox: Mailbox,
  revoked: () => Promise<void>,
): Promise<void> {
  try {
    const picked = await mailbox.pickup();
    if (!picked) {
      return;
    }
    const effects = interpretEvents(picked.events);
    if (effects.historyStale && !effects.deauthorized) {
      await staleHistory(env);
    }
    if (picked.next > (await mailbox.cursor())) {
      await mailbox.acknowledge(picked.next);
    }
    if (effects.deauthorized) {
      env.ctx.logger.warn('Strava: the athlete took the access back, the account is forgotten');
      await revoked();
    }
  } catch (error) {
    env.ctx.logger.warn({ error }, 'Strava: the mailbox pickup failed');
  }
}

/** The rides are read again when they are next asked for: at start, or by the large calendar. */
async function staleHistory(env: Env): Promise<void> {
  const cache = env.cache;
  if (!cache) {
    return;
  }
  const { historyAt: _read, ...rest } = cache;
  await keep(env, {
    ...rest,
    ...(cache.spans ? { spans: cache.spans.map((span) => ({ ...span, at: 0 })) } : {}),
  });
}

/**
 * Signs in on Strava's page in the system browser and exchanges the code through the relay. The
 * `state` is checked; the scopes the athlete granted are kept with the tokens.
 */
async function connect(
  env: Env,
  signIn: BrowserSignIn,
  mailbox: Mailbox,
  pickUp: () => Promise<void>,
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
    account(env, 'failed', {
      reason: error instanceof RateLimited ? 'rate-limited' : 'unreachable',
    });
    return;
  }
  const tokens =
    response.status === 200
      ? tokensOf(response.body, scopesOf(callback.searchParams.get('scope')))
      : undefined;
  if (!tokens) {
    report(false);
    ctx.logger.warn({ status: response.status }, 'Strava: the code exchange failed');
    account(env, 'failed', { reason: 'sign-in-rejected' });
    return;
  }
  await env.files.remove(CACHE_FILE).catch(() => undefined);
  await keepTokens(env, tokens);
  // The relay learns the athlete from the access token, once, over TLS, and keeps the public keys;
  // whether the registration worked does not decide the connect.
  await mailbox.register(tokens.accessToken).catch(() => false);
  report(true);
  // A new connection reads what it shows again.
  env.cache = undefined;
  await loadAthlete(env);
  await loadHistory(env, historyWindow(env.ctx.clock.now()), false);
  await pickUp();
}

/** Revokes the token at Strava (best effort) and forgets the account. */
async function disconnect(env: Env, mailbox: Mailbox): Promise<void> {
  if (await storedTokens(env)) {
    await api(env, 'auth', { method: 'POST', url: `${SITE}/oauth/deauthorize` }).catch(
      () => undefined,
    );
  }
  await forgetAccount(env, mailbox);
}

/**
 * Forgets the tokens, what was read and the registration at the relay (best effort): after a
 * disconnect, and when the athlete took the access back on Strava (Strava's API Agreement).
 */
async function forgetAccount(env: Env, mailbox: Mailbox): Promise<void> {
  await forgetTokens(env);
  env.cache = undefined;
  await env.files.remove(CACHE_FILE).catch(() => undefined);
  await mailbox.disconnect().catch(() => undefined);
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
    const athleteResponse = await api(env, 'athlete', {
      method: 'GET',
      url: `${SITE}/api/v3/athlete`,
    });
    if (athleteResponse.status !== 200) {
      throw new Error(`Strava answered ${athleteResponse.status} for the athlete`);
    }
    let zones: unknown;
    if (hasScope(await storedTokens(env), 'profile:read_all')) {
      const zonesResponse = await api(env, 'athlete', {
        method: 'GET',
        url: `${SITE}/api/v3/athlete/zones`,
      });
      if (zonesResponse.status === 200) {
        zones = JSON.parse(zonesResponse.body);
      } else if (zonesResponse.status !== 403) {
        throw new Error(`Strava answered ${zonesResponse.status} for the zones`);
      }
    }
    const athlete = toAthlete(JSON.parse(athleteResponse.body), zones);
    await keep(env, { ...env.cache, fetchedAt: ctx.clock.now(), athlete });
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
      ctx.logger.warn(
        { retryAfterMs: error.retryAfterMs },
        'Strava: rate limited, nothing more is sent for now',
      );
      account(env, 'failed', {
        reason: 'rate-limited',
        ...(cached?.athlete.name ? { athleteName: cached.athlete.name } : {}),
      });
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

const hasActivityScope = (tokens: StravaTokens | undefined) =>
  hasScope(tokens, 'activity:read_all') || hasScope(tokens, 'activity:read');

/** Local midnight of `date` plus `addDays`, epoch ms. */
function midnight(date: string, addDays = 0): number {
  return new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)) + addDays,
  ).getTime();
}

/**
 * The cycling activities of the days `span`, 100 a request; none where the token lacks the scope.
 * Strava selects by the start in UTC: a day more on each side, then the local dates decide.
 */
async function activitiesOf(env: Env, span: Span): Promise<CompletedWorkout[] | undefined> {
  const rides: CompletedWorkout[] = [];
  const after = Math.floor(midnight(span.oldest, -1) / 1000);
  const before = Math.floor(midnight(span.newest, 2) / 1000);
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const query = new URLSearchParams({
      after: String(after),
      before: String(before),
      page: String(page),
      per_page: String(PER_PAGE),
    });
    const response = await api(env, 'history', {
      method: 'GET',
      url: `${SITE}/api/v3/athlete/activities?${query}`,
    });
    if (response.status === 403) {
      return undefined;
    }
    if (response.status !== 200) {
      throw new Error(`Strava answered ${response.status} for the activities`);
    }
    const body: unknown = JSON.parse(response.body);
    rides.push(...toActivities(body));
    if (!Array.isArray(body)) throw new Error('Strava returned an invalid activity list');
    if (body.length < PER_PAGE) {
      break;
    }
  }
  return rides.filter((ride) => ride.date >= span.oldest && ride.date <= span.newest);
}

/**
 * Reads the rides of `span`: the last days at start (`asSpan` false), or a span the large calendar
 * asked for. The days read are replaced; the rest stays as long as the last days or a span held
 * holds it (ADR 0088). Offline or rate limited, what is held stands in, marked `offline`.
 */
async function loadHistory(env: Env, span: Span, asSpan: boolean): Promise<void> {
  const { ctx } = env;
  const tokens = await storedTokens(env);
  if (!tokens || !env.cache) {
    return;
  }
  if (!hasActivityScope(tokens)) {
    setHistory(env, 'unavailable');
    return;
  }
  const now = ctx.clock.now();
  try {
    const rides = await activitiesOf(env, span);
    // Disconnected meanwhile: nothing is kept.
    const cache = env.cache;
    if (!cache) {
      return;
    }
    if (rides === undefined) {
      setHistory(env, 'unavailable');
      return;
    }
    const spans = asSpan ? withSpan(cache.spans ?? [], { ...span, at: now }) : (cache.spans ?? []);
    const history = mergeDays(cache.history ?? [], span, rides, holds(historyWindow(now), spans));
    await keep(env, {
      ...cache,
      history,
      ...(spans.length > 0 ? { spans } : {}),
      ...(asSpan ? {} : { historyAt: now }),
    });
  } catch (error) {
    if (error instanceof NotConnected) {
      return;
    }
    if (error instanceof TokenRejected) {
      await rejectTokens(env);
      return;
    }
    ctx.logger.warn({ error }, 'Strava: the rides could not be loaded');
    setHistory(env, env.cache?.history ? 'offline' : 'unavailable');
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
  setHistory(
    env,
    status === 'loading' || status === 'unavailable'
      ? status
      : loaded?.history
        ? status
        : 'loading',
    loaded,
  );
  const writable =
    (status === 'ready' || status === 'offline') && env.tokens
      ? hasScope(env.tokens, 'profile:write')
      : false;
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
 * The rides done of Strava (`training.history`, ADR 0116): read only, since Strava has no endpoint
 * to delete an activity, and without a training load. Without the scope of the activities there
 * are none.
 */
function setHistory(
  env: Env,
  status: DataSourceStatus,
  loaded: Cache | undefined = env.cache,
): void {
  const shown =
    status !== 'unavailable' && env.tokens && !hasActivityScope(env.tokens)
      ? 'unavailable'
      : status;
  const rides = shown === 'unavailable' ? undefined : loaded?.history;
  env.ctx.state.set(trainingHistoryState, SERVICE, {
    provider: SERVICE,
    label: LABEL,
    status: shown,
    writable: false,
    remote: true,
    ...(rides && loaded?.historyAt !== undefined ? { fetchedAt: loaded.historyAt } : {}),
    ...(rides ? { data: { workouts: rides } } : {}),
  });
}

/**
 * Writes a change of the profile: the weight with `PUT /api/v3/athlete`. A change of any other
 * field is refused as read only, and nothing is sent; a weight the profile already has is not sent
 * either (ADR 0078).
 */
async function writeProfile(
  env: Env,
  asked: Omit<AthleteProfile, 'name'>,
): Promise<DataWriteResult> {
  const current = env.cache?.athlete;
  const differs = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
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
async function uploadActivity(
  env: Env,
  sessionId: string,
  file: string,
  name?: string,
): Promise<void> {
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

  const known = env.pendingUploads.get(sessionId);
  let progress: UploadProgress | undefined;
  if (known) {
    progress = { state: 'processing', id: known };
  } else {
    if (env.uncertain.has(sessionId) && hasActivityScope(tokens)) {
      try {
        const rides = await activitiesOf(env, historyWindow(ctx.clock.now()));
        if (rides?.some((ride) => ride.externalId === linkIdOf(sessionId))) {
          env.uncertain.delete(sessionId);
          upload('uploaded');
          return;
        }
      } catch (error) {
        await failed(error);
        return;
      }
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
    form.append(
      'file',
      new File([bytes], file.slice(file.lastIndexOf('/') + 1), {
        type: 'application/octet-stream',
      }),
    );
    form.append('data_type', 'fit');
    // The relay's links name a ride by this form of the session id (ADR 0079).
    form.append('external_id', linkIdOf(sessionId));
    // No `trainer` flag: Strava would take the ride for one without GPS and hide its route and
    // elevation; `sport_type` alone marks it as virtual (ADR 0116, amendment of 2026-12-04).
    form.append('sport_type', 'VirtualRide');
    if (name?.trim()) form.append('name', name.trim());
    // The platform encodes the multipart body and its boundary.
    const encoded = new Request(SITE, { method: 'POST', body: form });
    const body = new Uint8Array(await encoded.arrayBuffer());

    let response: HttpResponse;
    try {
      response = await api(env, 'upload', {
        method: 'POST',
        url: `${SITE}/api/v3/uploads`,
        headers: { 'content-type': encoded.headers.get('content-type') ?? 'multipart/form-data' },
        body,
      });
    } catch (error) {
      if (
        !(
          error instanceof TokenRejected ||
          error instanceof NotConnected ||
          error instanceof RateLimited
        )
      ) {
        env.uncertain.add(sessionId);
      }
      await failed(error);
      return;
    }
    if (response.status === 403) {
      upload('failed', 'token-rejected');
      return;
    }
    progress =
      response.status === 200 || response.status === 201
        ? uploadProgressOf(response.body)
        : undefined;

    if (!progress && (response.status >= 500 || response.status === 408 || response.status < 300)) {
      env.uncertain.add(sessionId);
      upload('failed', 'unreachable');
      return;
    }
    env.uncertain.delete(sessionId);
  }
  for (
    let attempt = 0;
    progress?.state === 'processing' && attempt < uploadPolling.attempts;
    attempt += 1
  ) {
    env.pendingUploads.set(sessionId, progress.id);
    await pause(uploadPolling.intervalMs);
    if (ctx.signal.aborted) return;
    try {
      const polled = await api(env, 'upload', {
        method: 'GET',
        url: `${SITE}/api/v3/uploads/${progress.id}`,
      });
      if (polled.status !== 200) {
        upload('failed', polled.status === 403 ? 'token-rejected' : 'unreachable');
        return;
      }
      progress = uploadProgressOf(polled.body) ?? progress;
    } catch (error) {
      await failed(error);
      return;
    }
  }

  if (progress?.state === 'processing') {
    env.pendingUploads.set(sessionId, progress.id);
    upload('failed', 'unreachable');
    return;
  }
  env.pendingUploads.delete(sessionId);
  if (progress?.state === 'done') {
    upload('uploaded');
    return;
  }
  ctx.logger.warn({ error: progress?.error }, 'Strava: the upload was rejected');
  upload('failed', 'rejected');
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The spans of a cache file that are well formed. */
const spansOf = (value: unknown): ReadSpan[] =>
  Array.isArray(value)
    ? value.flatMap((span: unknown) => {
        const { oldest, newest, at } = (
          typeof span === 'object' && span !== null ? span : {}
        ) as Record<string, unknown>;
        return typeof oldest === 'string' &&
          DATE.test(oldest) &&
          typeof newest === 'string' &&
          DATE.test(newest) &&
          typeof at === 'number'
          ? [{ oldest, newest, at }]
          : [];
      })
    : [];

/** The last athlete and rides read, if they can be read. */
async function readCache(files: AppFiles): Promise<Cache | undefined> {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(await files.read(CACHE_FILE))) as {
      fetchedAt?: unknown;
      athlete?: unknown;
      history?: unknown;
      historyAt?: unknown;
      spans?: unknown;
    };
    const athlete = athleteProfileSchema.safeParse(parsed.athlete);
    if (!athlete.success || typeof parsed.fetchedAt !== 'number') {
      return undefined;
    }
    const history = completedWorkoutSchema.array().safeParse(parsed.history);
    const spans = spansOf(parsed.spans);
    return {
      fetchedAt: parsed.fetchedAt,
      athlete: athlete.data,
      ...(history.success ? { history: history.data } : {}),
      ...(history.success && typeof parsed.historyAt === 'number'
        ? { historyAt: parsed.historyAt }
        : {}),
      ...(spans.length > 0 ? { spans } : {}),
    };
  } catch {
    return undefined;
  }
}
