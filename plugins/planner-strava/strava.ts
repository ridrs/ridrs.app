// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AthleteProfile, HeartRateZones, PowerZones } from '@ridrs/contracts';

/**
 * What Strava's answers mean for ridrs (ADR 0116): pure functions, no requests. Every answer is
 * untrusted: a field of the wrong shape is left out, never guessed.
 */

/** What `strava.tokens` holds in the secret store. */
export interface StravaTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Epoch seconds. */
  readonly expiresAt: number;
  /** The scopes the athlete granted; Strava lets them uncheck some on consent. */
  readonly scopes: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const positive = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;

/** The tokens of the secret store, if they are whole. */
export function parseTokens(raw: string | undefined): StravaTokens | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return undefined;
    }
    const { accessToken, refreshToken, expiresAt, scopes } = parsed;
    return typeof accessToken === 'string' &&
      accessToken !== '' &&
      typeof refreshToken === 'string' &&
      refreshToken !== '' &&
      typeof expiresAt === 'number' &&
      Array.isArray(scopes) &&
      scopes.every((scope) => typeof scope === 'string')
      ? { accessToken, refreshToken, expiresAt, scopes }
      : undefined;
  } catch {
    return undefined;
  }
}

/** The tokens of an answer of the relay's `/strava/oauth/token` or `/strava/oauth/refresh`. */
export function tokensOf(body: string, scopes: readonly string[]): StravaTokens | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!isRecord(parsed)) {
      return undefined;
    }
    const { access_token: accessToken, refresh_token: refreshToken, expires_at: expiresAt } = parsed;
    return typeof accessToken === 'string' &&
      accessToken !== '' &&
      typeof refreshToken === 'string' &&
      refreshToken !== '' &&
      typeof expiresAt === 'number' &&
      Number.isSafeInteger(expiresAt)
      ? { accessToken, refreshToken, expiresAt, scopes }
      : undefined;
  } catch {
    return undefined;
  }
}

/** The scopes of the `scope` parameter Strava's callback carries (comma separated). */
export const scopesOf = (raw: string | null): string[] =>
  (raw ?? '')
    .split(',')
    .map((scope) => scope.trim())
    .filter((scope) => scope !== '');

/** The athlete of `GET /api/v3/athlete`, with the zones of `GET /api/v3/athlete/zones` if read. */
export function toAthlete(athleteBody: unknown, zonesBody?: unknown): AthleteProfile {
  const athlete = isRecord(athleteBody) ? athleteBody : {};
  const name = [athlete.firstname, athlete.lastname]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .map((part) => part.trim())
    .join(' ');
  const ftp = positive(athlete.ftp);
  const weight = positive(athlete.weight);
  const zones = isRecord(zonesBody) ? zonesBody : {};
  const power = ftp !== undefined ? powerZonesOf(zones.power, ftp) : undefined;
  const heartRate = heartRateZonesOf(zones.heart_rate);
  return {
    ...(name ? { name } : {}),
    ...(ftp !== undefined ? { ftp: Math.round(ftp) } : {}),
    ...(weight !== undefined ? { weight } : {}),
    ...(power ? { powerZones: power } : {}),
    ...(heartRate ? { heartRateZones: heartRate } : {}),
  };
}

/** The upper bounds of Strava's zones (`{ min, max }`, the last open with `max: -1`), rising. */
function boundsOf(value: unknown): number[] | undefined {
  const zones = isRecord(value) && Array.isArray(value.zones) ? value.zones : undefined;
  if (!zones || zones.length < 2) {
    return undefined;
  }
  const bounds: number[] = [];
  for (const [index, zone] of zones.entries()) {
    const max = isRecord(zone) ? zone.max : undefined;
    const last = index === zones.length - 1;
    if (last) {
      // The last zone is open: Strava writes -1, or leaves the bound out.
      if (max !== undefined && max !== -1) {
        return undefined;
      }
    } else {
      const bound = positive(max);
      if (bound === undefined || bound <= (bounds.at(-1) ?? 0)) {
        return undefined;
      }
      bounds.push(bound);
    }
  }
  return bounds;
}

/** Strava's power zones in watts as ridrs keeps them, in % FTP; none where they do not rise. */
export function powerZonesOf(value: unknown, ftp: number): PowerZones | undefined {
  const bounds = boundsOf(value)?.map((watts) => Math.round((watts / ftp) * 100));
  if (!bounds || bounds.some((bound, index) => bound <= 0 || bound <= (bounds[index - 1] ?? 0))) {
    return undefined;
  }
  return [...bounds.map((upTo) => ({ upTo })), {}];
}

/** Strava's heart rate zones in bpm; none where they do not rise. */
export function heartRateZonesOf(value: unknown): HeartRateZones | undefined {
  const bounds = boundsOf(value)?.map(Math.round);
  return bounds ? [...bounds.map((upTo) => ({ upTo })), {}] : undefined;
}

/** What an answer of `POST /api/v3/uploads` or `GET /api/v3/uploads/{id}` says. */
export type UploadProgress =
  | { readonly state: 'processing'; readonly id: string }
  | { readonly state: 'done' }
  | { readonly state: 'failed'; readonly error: string };

/**
 * The state of an upload. A file Strava already has (`… duplicate of activity …`) counts as done:
 * the ride is there, and a second press must not fail.
 */
export function uploadProgressOf(body: string): UploadProgress | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) {
    return undefined;
  }
  const error = typeof parsed.error === 'string' && parsed.error !== '' ? parsed.error : undefined;
  if (error) {
    return /duplicate of/i.test(error) ? { state: 'done' } : { state: 'failed', error };
  }
  if (typeof parsed.activity_id === 'number' && parsed.activity_id > 0) {
    return { state: 'done' };
  }
  const id =
    typeof parsed.id_str === 'string' && /^\d{1,32}$/.test(parsed.id_str)
      ? parsed.id_str
      : typeof parsed.id === 'number' && Number.isSafeInteger(parsed.id) && parsed.id > 0
        ? String(parsed.id)
        : undefined;
  return id ? { state: 'processing', id } : undefined;
}
