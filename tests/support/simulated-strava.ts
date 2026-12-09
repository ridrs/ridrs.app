// SPDX-License-Identifier: AGPL-3.0-or-later

import { RidrsError } from '@ridrs/contracts';
import { LOOPBACK_PORT, type SignInRequest, type SignInResult } from './simulated-intervals-icu.ts';
import { RELAY_ORIGIN, SimulatedMailbox } from './simulated-mailbox.ts';

export interface HttpRequest {
  readonly method: string;
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array<ArrayBuffer>;
}

export interface HttpResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface UploadedStravaFile {
  readonly uploadId: string;
  readonly externalId: string | null;
  readonly name: string | null;
  readonly dataType: string | null;
  readonly trainer: string | null;
  readonly sportType: string | null;
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

interface PendingUpload {
  readonly id: number;
  readonly id_str: string;
  readonly external_id: string | null;
  pollsRemaining: number;
  error: string | null;
  activity_id: number | null;
}

const STRAVA_ORIGIN = 'https://www.strava.com';
const INITIAL_ACCESS_TOKEN = 'strava-access-token-1';
const INITIAL_REFRESH_TOKEN = 'strava-refresh-token-1';
const ISSUED_CODE = 'strava-auth-code-91b4';
export const DEFAULT_STRAVA_SCOPES =
  'read,profile:read_all,profile:write,activity:read_all,activity:write';

/**
 * Simulated Strava API v3 + stateless relay OAuth endpoints + browser sign-in for headless BDD
 * scenarios (ADR 0116). Enforces confidential token exchange via the relay, 6-hour token expiry,
 * granted scopes, weight-only profile updates, power zones in watts, and asynchronous upload polling.
 */
export class SimulatedStrava {
  athlete = {
    id: 67890,
    firstname: 'Alex',
    lastname: 'Rider',
    ftp: 250 as number | null,
    weight: 72 as number | null,
  };
  /** Power zones in watts (`max: -1` on the last open zone), as `GET /api/v3/athlete/zones` returns. */
  powerZonesWatts: Array<{ min: number; max: number }> = [
    { min: 0, max: 138 },
    { min: 138, max: 188 },
    { min: 188, max: 225 },
    { min: 225, max: 263 },
    { min: 263, max: 300 },
    { min: 300, max: -1 },
  ];
  /** Heart rate zones in bpm (`max: -1` on the last open zone). */
  heartRateZonesBpm: Array<{ min: number; max: number }> = [
    { min: 0, max: 120 },
    { min: 120, max: 145 },
    { min: 145, max: 162 },
    { min: 162, max: 178 },
    { min: 178, max: -1 },
  ];
  activities: Array<Record<string, unknown>> = [];
  /** Scopes the athlete grants on consent (athletes on Strava may uncheck scopes). */
  grantedScopes = DEFAULT_STRAVA_SCOPES;
  reachable = true;
  relayTokenReachable = true;
  uploadsReachable = true;
  writesReachable = true;
  writeStatus = 200;
  uploadStatus = 201;
  /** How many `GET /api/v3/uploads/{id}` polls return `activity_id: null` before processing finishes. */
  pollsBeforeReady = 1;
  /** Non-null makes upload processing finish with this Strava error string (e.g. duplicate or corrupt). */
  uploadProcessingError: string | null = null;
  refuseCodeExchange = false;
  refuseRefresh = false;

  validAccessToken: string | undefined = INITIAL_ACCESS_TOKEN;
  validRefreshToken: string | undefined = INITIAL_REFRESH_TOKEN;
  /** Unix epoch seconds when `validAccessToken` expires. */
  expiresAt = Math.floor(Date.UTC(2026, 10, 4, 14, 0, 0) / 1000);
  private refreshCounter = 1;
  private nextUploadId = 500;

  readonly mailbox = new SimulatedMailbox(() => this.validAccessToken);
  readonly secrets = new Map<string, string>();
  readonly requests: HttpRequest[] = [];
  readonly relayTokenRequests: Array<{
    readonly path: string;
    readonly body: Record<string, unknown>;
  }> = [];
  readonly uploads: UploadedStravaFile[] = [];
  readonly uploadPolls: string[] = [];
  private readonly pendingUploads = new Map<string, PendingUpload>();
  readonly openedUrls: string[] = [];
  deepLink = false;
  lastCallbackWasDeepLink = false;
  rateLimit: { readonly retryAfterSeconds: number } | undefined;

  private pendingSignIn?: {
    readonly url: URL;
    readonly redirectUri: string;
    resolve(result: SignInResult): void;
    reject(error: Error): void;
  };

  get token(): string {
    return this.validAccessToken ?? INITIAL_ACCESS_TOKEN;
  }

  get refreshToken(): string {
    return this.validRefreshToken ?? INITIAL_REFRESH_TOKEN;
  }

  requestLines(): string[] {
    return this.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`);
  }

  countRequests(call: string): number {
    const pattern = new RegExp(
      `^${call.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
    );
    return this.requestLines().filter((line) => pattern.test(line)).length;
  }

  readonly secretStore = {
    get: async (key: string) => this.secrets.get(key),
    set: async (key: string, value: string) => {
      this.secrets.set(key, value);
    },
    remove: async (key: string) => {
      this.secrets.delete(key);
    },
  };

  readonly signIn = {
    /** Replaced by a getter on the simulation's `deepLink` in the constructor. */
    deepLink: false,
    signIn: (request: SignInRequest): Promise<SignInResult> => {
      const redirectUri =
        this.deepLink && request.relayRedirectUri
          ? request.relayRedirectUri
          : `http://127.0.0.1:${LOOPBACK_PORT}${request.callbackPath}`;
      const authUrl = request.authorizationUrl(redirectUri);
      this.openedUrls.push(authUrl);
      return new Promise<SignInResult>((resolve, reject) => {
        this.pendingSignIn = { url: new URL(authUrl), redirectUri, resolve, reject };
      });
    },
  };

  constructor() {
    Object.defineProperty(this.signIn, 'deepLink', {
      get: () => this.deepLink,
      enumerable: true,
    });
  }

  get signInWaiting(): boolean {
    return this.pendingSignIn !== undefined;
  }

  approveSignIn(scopes = this.grantedScopes): void {
    const pending = this.pendingSignIn;
    if (!pending) throw new Error('No Strava sign-in is waiting');
    this.pendingSignIn = undefined;
    const state = pending.url.searchParams.get('state') ?? '';
    const params = new URLSearchParams({ code: ISSUED_CODE, state, scope: scopes });
    const viaRelay = pending.redirectUri.startsWith(RELAY_ORIGIN);
    this.lastCallbackWasDeepLink = viaRelay;
    const callbackUrl = viaRelay
      ? `ridrs://oauth/strava?${params.toString()}`
      : `${pending.redirectUri}?${params.toString()}`;
    pending.resolve({ redirectUri: pending.redirectUri, callbackUrl });
  }

  declineSignIn(): void {
    const pending = this.pendingSignIn;
    if (!pending) throw new Error('No Strava sign-in is waiting');
    this.pendingSignIn = undefined;
    const state = pending.url.searchParams.get('state') ?? '';
    const params = new URLSearchParams({ error: 'access_denied', state });
    const viaRelay = pending.redirectUri.startsWith(RELAY_ORIGIN);
    const callbackUrl = viaRelay
      ? `ridrs://oauth/strava?${params.toString()}`
      : `${pending.redirectUri}?${params.toString()}`;
    pending.resolve({ redirectUri: pending.redirectUri, callbackUrl });
  }

  returnDifferentState(): void {
    const pending = this.pendingSignIn;
    if (!pending) throw new Error('No Strava sign-in is waiting');
    this.pendingSignIn = undefined;
    const params = new URLSearchParams({
      code: ISSUED_CODE,
      state: 'tampered-state-value-12345678',
    });
    const viaRelay = pending.redirectUri.startsWith(RELAY_ORIGIN);
    const callbackUrl = viaRelay
      ? `ridrs://oauth/strava?${params.toString()}`
      : `${pending.redirectUri}?${params.toString()}`;
    pending.resolve({ redirectUri: pending.redirectUri, callbackUrl });
  }

  cancelSignIn(): void {
    const pending = this.pendingSignIn;
    if (!pending) throw new Error('No Strava sign-in is waiting');
    this.pendingSignIn = undefined;
    pending.reject(new RidrsError('sign-in-cancelled', 'Cancelled'));
  }

  readonly http = {
    request: async (request: HttpRequest): Promise<HttpResponse> => {
      const url = new URL(request.url);
      if (
        url.origin === RELAY_ORIGIN &&
        (url.pathname === '/strava/oauth/token' || url.pathname === '/strava/oauth/refresh')
      ) {
        return this.handleRelayOAuth(url.pathname, request);
      }
      const relay = this.mailbox.handle(request);
      if (relay) return relay;
      return this.handleStravaApi(request);
    },
  };

  handleRelayOAuth(pathname: string, request: HttpRequest): HttpResponse {
    if (!this.relayTokenReachable || !this.reachable) {
      throw new Error('getaddrinfo ENOTFOUND ridrs.app');
    }
    const raw = typeof request.body === 'string' ? request.body : '';
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    this.relayTokenRequests.push({ path: pathname, body });
    if ('client_secret' in body) {
      throw new Error('Client must never send a client_secret');
    }
    if (pathname === '/strava/oauth/token') {
      if (this.refuseCodeExchange || body.code !== ISSUED_CODE) {
        return json(401, { error: 'unauthorized' });
      }
      this.validAccessToken ??= INITIAL_ACCESS_TOKEN;
      this.validRefreshToken ??= INITIAL_REFRESH_TOKEN;
      return json(200, {
        access_token: this.validAccessToken,
        refresh_token: this.validRefreshToken,
        expires_at: this.expiresAt,
      });
    }
    if (
      this.refuseRefresh ||
      !this.validRefreshToken ||
      body.refresh_token !== this.validRefreshToken
    ) {
      return json(401, { error: 'unauthorized' });
    }
    this.refreshCounter += 1;
    this.validAccessToken = `strava-access-token-${this.refreshCounter}`;
    this.validRefreshToken = `strava-refresh-token-${this.refreshCounter}`;
    this.expiresAt = Math.floor(Date.now() / 1000) + 6 * 3600;
    return json(200, {
      access_token: this.validAccessToken,
      refresh_token: this.validRefreshToken,
      expires_at: this.expiresAt,
    });
  }

  handleStravaApi(request: HttpRequest): HttpResponse {
    this.requests.push(request);
    if (!this.reachable) {
      throw new Error('getaddrinfo ENOTFOUND www.strava.com');
    }
    const url = new URL(request.url);
    if (url.origin !== STRAVA_ORIGIN) {
      return json(404, { error: `Unknown host ${url.origin}` });
    }
    if (this.rateLimit) {
      return {
        status: 429,
        headers: { 'retry-after': String(this.rateLimit.retryAfterSeconds) },
        body: JSON.stringify({ message: 'Rate Limit Exceeded' }),
      };
    }
    if (request.method === 'POST' && url.pathname === '/oauth/deauthorize') {
      if (!this.authorized(request)) return json(401, { message: 'Authorization Error' });
      const accessToken = this.validAccessToken;
      this.validAccessToken = undefined;
      this.validRefreshToken = undefined;
      return json(200, { access_token: accessToken });
    }
    if (!this.authorized(request)) {
      return json(401, { message: 'Authorization Error' });
    }

    const scopes = new Set(this.grantedScopes.split(',').map((s) => s.trim()));

    if (request.method === 'GET' && url.pathname === '/api/v3/athlete') {
      return json(200, {
        id: this.athlete.id,
        firstname: this.athlete.firstname,
        lastname: this.athlete.lastname,
        ...(this.athlete.ftp !== null ? { ftp: this.athlete.ftp } : {}),
        ...(this.athlete.weight !== null ? { weight: this.athlete.weight } : {}),
      });
    }

    if (request.method === 'GET' && url.pathname === '/api/v3/athlete/zones') {
      if (!scopes.has('profile:read_all')) {
        return json(403, { message: 'Forbidden' });
      }
      return json(200, {
        heart_rate: { custom_zones: false, zones: this.heartRateZonesBpm },
        power: { custom_zones: true, zones: this.powerZonesWatts },
      });
    }

    if (request.method === 'PUT' && url.pathname === '/api/v3/athlete') {
      if (!this.writesReachable) {
        throw new Error('ECONNRESET');
      }
      if (!scopes.has('profile:write')) {
        return json(403, { message: 'Forbidden' });
      }
      if (this.writeStatus !== 200) {
        return json(this.writeStatus, { message: 'Rejected' });
      }
      const raw = typeof request.body === 'string' ? request.body : '';
      const parsed = raw.startsWith('{')
        ? (JSON.parse(raw) as Record<string, unknown>)
        : Object.fromEntries(new URLSearchParams(raw));
      const weight = Number(parsed.weight ?? url.searchParams.get('weight'));
      if (Number.isFinite(weight) && weight > 0) {
        this.athlete.weight = weight;
      }
      return json(200, {
        id: this.athlete.id,
        firstname: this.athlete.firstname,
        lastname: this.athlete.lastname,
        ...(this.athlete.ftp !== null ? { ftp: this.athlete.ftp } : {}),
        ...(this.athlete.weight !== null ? { weight: this.athlete.weight } : {}),
      });
    }

    if (request.method === 'GET' && url.pathname === '/api/v3/athlete/activities') {
      if (!scopes.has('activity:read_all') && !scopes.has('activity:read')) {
        return json(403, { message: 'Forbidden' });
      }
      const after = url.searchParams.has('after')
        ? Number(url.searchParams.get('after')) * 1000
        : -Infinity;
      const before = url.searchParams.has('before')
        ? Number(url.searchParams.get('before')) * 1000
        : Infinity;
      const matching = this.activities.filter((activity) => {
        const start = typeof activity.start_date === 'string' ? Date.parse(activity.start_date) : 0;
        return start >= after && start <= before;
      });
      return json(200, matching);
    }

    if (request.method === 'POST' && url.pathname === '/api/v3/uploads') {
      if (!this.uploadsReachable) {
        throw new Error('ECONNRESET');
      }
      if (!scopes.has('activity:write')) {
        return json(403, { message: 'Forbidden' });
      }
      if (this.uploadStatus !== 201 && this.uploadStatus !== 200) {
        return json(this.uploadStatus, { message: 'Upload rejected' });
      }
      const bytes =
        request.body instanceof Uint8Array
          ? request.body
          : new TextEncoder().encode(request.body ?? '');
      const parsed = parseMultipart(bytes, headerOf(request, 'content-type') ?? '');
      const id = ++this.nextUploadId;
      const idStr = String(id);
      const externalId = parsed.fields.get('external_id') ?? null;
      this.uploads.push({
        uploadId: idStr,
        externalId,
        name: parsed.fields.get('name') ?? null,
        dataType: parsed.fields.get('data_type') ?? null,
        trainer: parsed.fields.get('trainer') ?? null,
        sportType: parsed.fields.get('sport_type') ?? null,
        fileName: parsed.fileName,
        bytes: parsed.fileBytes,
      });
      const readyNow = this.pollsBeforeReady <= 0;
      const pending: PendingUpload = {
        id,
        id_str: idStr,
        external_id: externalId,
        pollsRemaining: this.pollsBeforeReady,
        error: this.uploadProcessingError,
        activity_id: this.uploadProcessingError ? null : id * 10,
      };
      this.pendingUploads.set(idStr, pending);
      return json(201, {
        id,
        id_str: idStr,
        external_id: externalId,
        error: readyNow ? pending.error : null,
        status: readyNow
          ? pending.error
            ? 'There was an error processing your activity.'
            : 'Your activity is ready.'
          : 'Your activity is still being processed.',
        activity_id: readyNow ? pending.activity_id : null,
      });
    }

    const uploadMatch = /^\/api\/v3\/uploads\/(\d+)$/.exec(url.pathname);
    if (request.method === 'GET' && uploadMatch) {
      if (!this.uploadsReachable) {
        throw new Error('ECONNRESET');
      }
      const idStr = uploadMatch[1] ?? '';
      this.uploadPolls.push(idStr);
      const pending = this.pendingUploads.get(idStr);
      if (!pending) return json(404, { message: 'Not Found' });
      pending.pollsRemaining -= 1;
      const ready = pending.pollsRemaining <= 0;
      return json(200, {
        id: pending.id,
        id_str: pending.id_str,
        external_id: pending.external_id,
        error: ready ? pending.error : null,
        status: ready
          ? pending.error
            ? 'There was an error processing your activity.'
            : 'Your activity is ready.'
          : 'Your activity is still being processed.',
        activity_id: ready ? pending.activity_id : null,
      });
    }

    return json(404, { message: `Unhandled Strava route ${request.method} ${url.pathname}` });
  }

  private authorized(request: HttpRequest): boolean {
    if (!this.validAccessToken) return false;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (nowSeconds >= this.expiresAt) return false;
    const auth = headerOf(request, 'authorization');
    return auth === `Bearer ${this.validAccessToken}`;
  }
}

function headerOf(request: HttpRequest, lowerName: string): string | undefined {
  return Object.entries(request.headers ?? {}).find(([k]) => k.toLowerCase() === lowerName)?.[1];
}

function json(status: number, body: unknown): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

function parseMultipart(
  bytes: Uint8Array,
  contentType: string,
): { fields: Map<string, string>; fileName: string; fileBytes: Uint8Array } {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2] ?? '';
  const raw = Buffer.from(bytes).toString('latin1');
  const parts = boundary ? raw.split(`--${boundary}`) : [];
  const fields = new Map<string, string>();
  let fileName = '';
  let fileBytes = new Uint8Array();
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd < 0) continue;
    const headers = part.slice(0, headerEnd);
    const content = part.slice(headerEnd + 4).replace(/\r\n$/, '');
    const name = /name="([^"]+)"/.exec(headers)?.[1];
    const file = /filename="([^"]+)"/.exec(headers)?.[1];
    if (file !== undefined) {
      fileName = file;
      fileBytes = new Uint8Array(Buffer.from(content, 'latin1'));
    } else if (name !== undefined) {
      fields.set(name, Buffer.from(content, 'latin1').toString('utf8'));
    }
  }
  return { fields, fileName, fileBytes };
}
