// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AthleteProfile, DataWriteResult } from '@ridrs/contracts';
import { localDate } from '@ridrs/remote-provider';
import { keep } from './cache.ts';
import { zoneSettings } from './intervals.ts';
import type { Env } from './model.ts';
import { send } from './write.ts';

/**
 * Writes a change of the profile: the weight to today's wellness record, the FTP, the maximum heart
 * rate (`max_hr`), the LTHR (`lthr`) and the zones to the Ride settings (the FTP into the field it was read from; ADR
 * 0082). `icu_weight` is never
 * written. A value the profile already has is not sent (ADR 0078): at most two requests, none for
 * no change.
 */
export async function writeProfile(
  env: Env,
  asked: Omit<AthleteProfile, 'name'>,
): Promise<DataWriteResult> {
  const { ctx, held } = env;
  const current = held.cache?.athlete;
  const differs = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  const zones = {
    ...(asked.powerZones !== undefined && differs(asked.powerZones, current?.powerZones)
      ? { powerZones: asked.powerZones }
      : {}),
    ...(asked.heartRateZones !== undefined && differs(asked.heartRateZones, current?.heartRateZones)
      ? { heartRateZones: asked.heartRateZones }
      : {}),
  };
  const change = {
    ...(asked.weight !== undefined && asked.weight !== current?.weight
      ? { weight: asked.weight }
      : {}),
    ...(asked.ftp !== undefined && asked.ftp !== current?.ftp ? { ftp: asked.ftp } : {}),
    ...(asked.maxHeartRate !== undefined && asked.maxHeartRate !== current?.maxHeartRate
      ? { maxHeartRate: asked.maxHeartRate }
      : {}),
    ...(asked.lthr !== undefined && asked.lthr !== current?.lthr ? { lthr: asked.lthr } : {}),
    ...zones,
  };
  if (change.weight !== undefined) {
    const sent = await send(
      env,
      'profile-write',
      'PUT',
      `/api/v1/athlete/0/wellness/${localDate(ctx.clock.now())}`,
      {
        weight: change.weight,
      },
    );
    if (!sent.ok) {
      return sent;
    }
  }
  if (
    change.ftp !== undefined ||
    change.maxHeartRate !== undefined ||
    change.lthr !== undefined ||
    Object.keys(zones).length > 0
  ) {
    // The open last heart rate zone goes back with the bound intervals.icu had for it, else the
    // maximum heart rate; 220 bpm only when neither is known.
    const top = held.heartRateTop ?? current?.maxHeartRate ?? 220;
    const sent = await send(env, 'profile-write', 'PUT', '/api/v1/athlete/0/sport-settings/Ride', {
      ...(change.ftp !== undefined ? { [held.ftpField]: change.ftp } : {}),
      ...(change.maxHeartRate !== undefined ? { max_hr: change.maxHeartRate } : {}),
      ...(change.lthr !== undefined ? { lthr: change.lthr } : {}),
      ...zoneSettings(zones, top),
    });
    if (!sent.ok) {
      return sent;
    }
  }
  if (held.cache && Object.keys(change).length > 0) {
    await keep(env, { ...held.cache, athlete: { ...held.cache.athlete, ...change } });
  }
  return { ok: true };
}
