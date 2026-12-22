// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type CapabilityContract,
  definePlugin,
  deviceConnectionChangedEvent,
  type EstimationStrategy,
  type EventDefinition,
  type MeasurementPayload,
  type MetricCapability,
  type MetricReading,
  type MetricUnavailableReason,
  type MetricUnit,
  type PluginContext,
  type PluginDefinition,
} from '@ridrs/contracts';

export interface MetricPluginOptions<TUnit extends MetricUnit> {
  readonly unit: TUnit;
  /** Lower-case name for messages, e.g. "power". */
  readonly name: string;
  readonly measurementEvent: EventDefinition<MeasurementPayload>;
  readonly metricEvent: EventDefinition<MetricReading<TUnit>>;
  readonly capability: CapabilityContract<MetricCapability<TUnit>, 'single'>;
  /** How the metric's series estimates values after the last measurement. */
  readonly strategy: EstimationStrategy;
  /**
   * Events that say the source is not to be trusted any more, before its series would go stale
   * (e.g. the trainer stopped shifting by itself): the metric becomes `unavailable` at once.
   */
  readonly lostBy?: readonly MetricLostBy[];
}

export interface MetricLostBy {
  readonly event: EventDefinition<unknown>;
  readonly isLost: (payload: unknown) => boolean;
}

/** An event that makes a metric unavailable at once, when `isLost(payload)`. */
export function lostWhen<T>(
  event: EventDefinition<T>,
  isLost: (payload: T) => boolean,
): MetricLostBy {
  return {
    event: event as EventDefinition<unknown>,
    isLost: (payload) => isLost(payload as T),
  };
}

/**
 * A device-agnostic metric plugin: the first delivering device is the source while it is
 * available, every accepted measurement goes into the metric's temporal series, and the metric
 * becomes unavailable when the series goes stale or the device is lost. It never invents values.
 */
export function defineMetricPlugin<TUnit extends MetricUnit>(
  options: MetricPluginOptions<TUnit>,
): PluginDefinition {
  const { unit } = options;
  const readings = new WeakMap<PluginContext['instance'], { current: MetricReading<TUnit> }>();
  const empty = (ctx: PluginContext): MetricReading<TUnit> => ({
    status: 'unavailable',
    unit,
    reason: 'no-source',
    since: ctx.clock.now(),
  });

  return definePlugin({
    initialize(ctx) {
      const reading = { current: empty(ctx) };
      readings.set(ctx.instance, reading);
      ctx.capabilities.provide(options.capability, { latest: () => reading.current });
    },

    start(ctx) {
      const latest = readings.get(ctx.instance);
      if (!latest) throw new Error('metric state is not initialized');
      latest.current = empty(ctx);
      const writer = ctx.temporal.writer(options.capability, { strategy: options.strategy });
      // The active device can disappear while its last measurements still belong to the series.
      let activeDeviceId: string | undefined;
      let recordedDeviceId: string | undefined;
      const reportedExtraDevices = new Set<string>();

      const publish = (reading: MetricReading<TUnit>): void => {
        latest.current = reading;
        ctx.events.publish(options.metricEvent, reading);
      };

      const becomeUnavailable = (reason: MetricUnavailableReason): void => {
        activeDeviceId = undefined;
        publish({ status: 'unavailable', unit, reason, since: ctx.clock.now() });
      };

      // Staleness comes from the series: its silence threshold fits the source's own rate.
      ctx.temporal.reader(options.capability).onFreshnessChange((freshness) => {
        if (freshness === 'stale' && activeDeviceId !== undefined) {
          becomeUnavailable('stale');
        }
      });

      ctx.events.subscribe(options.measurementEvent, ({ payload }) => {
        if (activeDeviceId !== undefined && activeDeviceId !== payload.deviceId) {
          if (!reportedExtraDevices.has(payload.deviceId)) {
            reportedExtraDevices.add(payload.deviceId);
            ctx.reportDiagnostic(
              'multiple-sources',
              `Ignoring ${options.name} from device "${payload.deviceId}": "${activeDeviceId}" is the active source`,
              { activeDeviceId, ignoredDeviceId: payload.deviceId },
            );
          }
          return;
        }
        if (recordedDeviceId !== undefined && recordedDeviceId !== payload.deviceId) {
          writer.reset();
        }
        recordedDeviceId = payload.deviceId;
        const result = writer.record({
          value: payload.value,
          measuredAt: payload.measuredAt,
          receivedAt: payload.receivedAt,
          sourceId: payload.deviceId,
        });
        // A late or duplicate measurement changes nothing: the metric never moves backwards.
        if (result !== 'accepted') {
          return;
        }
        activeDeviceId = payload.deviceId;
        publish({
          status: 'available',
          value: payload.value,
          unit,
          deviceId: payload.deviceId,
          measuredAt: payload.measuredAt,
          receivedAt: payload.receivedAt,
        });
      });

      for (const { event, isLost } of options.lostBy ?? []) {
        ctx.events.subscribe(event, ({ payload }) => {
          if (activeDeviceId !== undefined && isLost(payload)) {
            writer.markUnavailable('disconnected', ctx.clock.now());
            becomeUnavailable('disconnected');
          }
        });
      }

      ctx.events.subscribe(deviceConnectionChangedEvent, ({ payload }) => {
        const lost = payload.state === 'reconnecting' || payload.state === 'disconnected';
        if (lost && payload.deviceId === activeDeviceId) {
          writer.markUnavailable('disconnected', ctx.clock.now());
          becomeUnavailable('disconnected');
        }
      });
    },
  });
}
