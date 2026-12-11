// SPDX-License-Identifier: AGPL-3.0-or-later

import { athleteProfileState, athleteProfileUpdateService, definePlugin } from '@ridrs/contracts';

/** What a scenario made of this provider before the host started (the World's `dataSourceFixture`). */
interface FixtureConfig {
  readonly status?: 'ready' | 'offline' | 'unavailable';
  readonly weight?: number;
  readonly writableFields?: readonly string[];
  /** s, the provider's window for an FTP from sustained power (ADR 0172). */
  readonly ftpEstimateSeconds?: number;
}

const CONFIG = Symbol.for('ridrs.fixture.data-source');

/**
 * A second provider of the athlete profile (ADR 0075), so scenarios can show two choices. It owns
 * the key `fixture-cloud`, cannot be written unless `writableFields` is configured, and is ready
 * with an athlete of 250 W and 90 kg unless a scenario made it offline or unavailable.
 */
export default definePlugin({
  start(ctx) {
    const config = ((globalThis as Record<symbol, unknown>)[CONFIG] ?? {}) as FixtureConfig;
    const status = config.status ?? 'ready';
    const writableFields = config.writableFields;
    const writable =
      writableFields !== undefined && writableFields.length > 0 && status === 'ready';
    let currentWeight = config.weight ?? 90;

    const publish = () => {
      ctx.state.set(athleteProfileState, 'fixture-cloud', {
        provider: 'fixture-cloud',
        label: 'Fixture cloud',
        status,
        writable,
        ...(writableFields ? { writableFields, remote: true } : {}),
        ...(status === 'unavailable'
          ? {}
          : {
              fetchedAt: ctx.clock.now(),
              data: {
                name: 'Alex Rider',
                ftp: 250,
                weight: currentWeight,
                ...(writableFields ? { powerZones: [{ upTo: 75 }, {}] } : {}),
                ...(config.ftpEstimateSeconds
                  ? { ftpEstimateSeconds: config.ftpEstimateSeconds }
                  : {}),
              },
            }),
      });
    };

    publish();

    ctx.services.provide(athleteProfileUpdateService, ({ key: _key, ...change }) => {
      if (!writable || !writableFields) {
        return { ok: false as const, reason: 'read-only' as const };
      }
      const keys = Object.keys(change).filter(
        (k) => change[k as keyof typeof change] !== undefined,
      );
      if (keys.some((k) => !writableFields.includes(k))) {
        return { ok: false as const, reason: 'read-only' as const };
      }
      if (change.weight !== undefined) {
        currentWeight = change.weight;
        publish();
      }
      return { ok: true as const };
    });
  },
});
