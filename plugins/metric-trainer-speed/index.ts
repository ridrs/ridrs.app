// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  measurementTrainerSpeedEvent,
  metricTrainerSpeedCapability,
  metricTrainerSpeedEvent,
  trainerControlChangedEvent,
  trainerZwiftDataEvent,
} from '@ridrs/contracts';
import { defineMetricPlugin, lostWhen } from '@ridrs/metric-source';

// The wheel of a trainer that shifts by itself speeds up and slows down smoothly between its 1 Hz
// reports: the series follows the trend a little way, then holds (ADR 0134).
export default defineMetricPlugin({
  unit: 'm/s',
  name: 'trainer speed',
  measurementEvent: measurementTrainerSpeedEvent,
  metricEvent: metricTrainerSpeedEvent,
  capability: metricTrainerSpeedCapability,
  strategy: 'damped-trend',
  // The speed is the ride's only while the trainer shifts and its speed is trusted: the moment it
  // stops, or the riding data's speed is not trusted, the series says so instead of going stale.
  lostBy: [
    lostWhen(trainerControlChangedEvent, (payload) => payload.shifting?.active !== 'trainer'),
    lostWhen(
      trainerZwiftDataEvent,
      (payload) => payload.kind === 'riding-data' && payload.speed === undefined,
    ),
  ],
});
