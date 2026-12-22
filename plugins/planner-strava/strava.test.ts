// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  interpretEvents,
  parseTokens,
  scopesOf,
  toActivities,
  toAthlete,
  tokensOf,
  uploadProgressOf,
} from './strava.ts';

describe('the athlete of Strava', () => {
  const zones = {
    power: {
      zones: [
        { min: 0, max: 138 },
        { min: 138, max: 188 },
        { min: 188, max: 225 },
        { min: 225, max: 263 },
        { min: 263, max: 300 },
        { min: 300, max: -1 },
      ],
    },
    heart_rate: {
      zones: [
        { min: 0, max: 120 },
        { min: 120, max: 145 },
        { min: 145, max: 162 },
        { min: 162, max: 178 },
        { min: 178, max: -1 },
      ],
    },
  };

  it('has the name, FTP and weight, the power zones in % FTP and the heart rate zones in bpm', () => {
    expect(
      toAthlete({ firstname: 'Alex', lastname: 'Rider', ftp: 250, weight: 72 }, zones),
    ).toEqual({
      name: 'Alex Rider',
      ftp: 250,
      weight: 72,
      powerZones: [{ upTo: 55 }, { upTo: 75 }, { upTo: 90 }, { upTo: 105 }, { upTo: 120 }, {}],
      heartRateZones: [{ upTo: 120 }, { upTo: 145 }, { upTo: 162 }, { upTo: 178 }, {}],
    });
  });

  it('has no power zones without an FTP, and leaves out what is missing or malformed', () => {
    expect(toAthlete({ firstname: 'Alex', ftp: null, weight: 0 }, zones)).toEqual({
      name: 'Alex',
      heartRateZones: [{ upTo: 120 }, { upTo: 145 }, { upTo: 162 }, { upTo: 178 }, {}],
    });
    expect(
      toAthlete('nonsense', { power: { zones: [{ max: 200 }, { max: 100 }, { max: -1 }] } }),
    ).toEqual({});
  });

  it('drops zones that do not rise or whose last zone is closed', () => {
    const falling = { heart_rate: { zones: [{ max: 150 }, { max: 140 }, { max: -1 }] } };
    const closed = { heart_rate: { zones: [{ max: 140 }, { max: 150 }] } };
    expect(toAthlete({}, falling).heartRateZones).toBeUndefined();
    expect(toAthlete({}, closed).heartRateZones).toBeUndefined();
  });
});

describe('the tokens', () => {
  it('come from the relay with the scopes the athlete granted', () => {
    const body = JSON.stringify({
      access_token: 'a',
      refresh_token: 'r',
      expires_at: 1_793_800_000,
    });
    expect(tokensOf(body, scopesOf('read, profile:write,'))).toEqual({
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: 1_793_800_000,
      scopes: ['read', 'profile:write'],
    });
    expect(tokensOf('{"access_token":"a"}', [])).toBeUndefined();
    expect(tokensOf('not json', [])).toBeUndefined();
  });

  it('are read back from the secret store only when whole', () => {
    const kept = { accessToken: 'a', refreshToken: 'r', expiresAt: 1, scopes: ['read'] };
    expect(parseTokens(JSON.stringify(kept))).toEqual(kept);
    expect(parseTokens(JSON.stringify({ ...kept, scopes: 'read' }))).toBeUndefined();
    expect(parseTokens(undefined)).toBeUndefined();
    expect(parseTokens('{')).toBeUndefined();
  });
});

describe('an upload', () => {
  it('is processing until Strava names the activity', () => {
    expect(
      uploadProgressOf(JSON.stringify({ id: 501, id_str: '501', activity_id: null, error: null })),
    ).toEqual({
      state: 'processing',
      id: '501',
    });
    expect(uploadProgressOf(JSON.stringify({ id_str: '501', activity_id: 5010 }))).toEqual({
      state: 'done',
    });
  });

  it('is done when Strava already has the file, and failed for any other error', () => {
    expect(
      uploadProgressOf(JSON.stringify({ error: 'ride.fit duplicate of activity 4242' })),
    ).toEqual({
      state: 'done',
    });
    expect(uploadProgressOf(JSON.stringify({ error: 'Improperly formatted data.' }))).toEqual({
      state: 'failed',
      error: 'Improperly formatted data.',
    });
  });

  it('is unknown for an answer that names no upload', () => {
    expect(uploadProgressOf(JSON.stringify({ id_str: '../x' }))).toBeUndefined();
    expect(uploadProgressOf('[]')).toBeUndefined();
  });
});

describe('the activities of Strava', () => {
  const activity = (fields: Record<string, unknown>) => ({
    id: 12001,
    name: 'Sweet Spot',
    sport_type: 'Ride',
    start_date: '2026-11-02T06:30:00Z',
    start_date_local: '2026-11-02T07:30:00Z',
    moving_time: 3600,
    suffer_score: 42,
    external_id: 'garmin_push_4711',
    ...fields,
  });

  it('are the cycling ones, on their local date, with the start, the time and no training load', () => {
    expect(toActivities([activity({})])).toEqual([
      {
        id: '12001',
        date: '2026-11-02',
        startedAt: Date.UTC(2026, 10, 2, 6, 30),
        name: 'Sweet Spot',
        sport: 'ride',
        durationSeconds: 3600,
        externalId: 'garmin_push_4711',
      },
    ]);
  });

  it('know a virtual ride, a gravel ride and an older activity with only its type', () => {
    const rides = toActivities([
      activity({ id: 1, sport_type: 'VirtualRide' }),
      activity({ id: 2, sport_type: 'GravelRide', start_date: '2026-11-02T07:30:00Z' }),
      activity({ id: 3, sport_type: undefined, type: 'Ride', start_date: '2026-11-02T08:30:00Z' }),
    ]);
    expect(rides.map((ride) => [ride.id, ride.sport])).toEqual([
      ['1', 'virtual-ride'],
      ['2', 'ride'],
      ['3', 'ride'],
    ]);
  });

  it('leave out other sports and activities of the wrong shape', () => {
    expect(
      toActivities([
        activity({ sport_type: 'Run' }),
        activity({ id: 'x' }),
        activity({ start_date_local: 'yesterday' }),
        null,
      ]),
    ).toEqual([]);
    expect(toActivities({ message: 'Rate Limit Exceeded' })).toEqual([]);
  });
});

describe('the events of the mailbox', () => {
  it('make the rides stale when an activity changed', () => {
    for (const type of [
      'STRAVA_ACTIVITY_CREATED',
      'STRAVA_ACTIVITY_UPDATED',
      'STRAVA_ACTIVITY_DELETED',
    ]) {
      expect(interpretEvents([{ type }])).toEqual({ historyStale: true, deauthorized: false });
    }
  });

  it('forget the account on a deauthorization, and ignore what they do not know', () => {
    expect(interpretEvents([{ type: 'STRAVA_DEAUTHORIZED' }])).toEqual({
      historyStale: false,
      deauthorized: true,
    });
    expect(interpretEvents([{ type: 'CALENDAR_UPDATED' }])).toEqual({
      historyStale: false,
      deauthorized: false,
    });
  });
});
