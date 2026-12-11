// SPDX-License-Identifier: Apache-2.0

import { z } from 'zod';
import { defineDataType, providerIdSchema } from './data-sources.ts';
import { defineEvent } from './events.ts';
import { defineUiCapability } from './ui-capabilities.ts';

/**
 * Training zones by their upper bounds, lowest first (ADR 0082): every zone but the last has
 * `upTo`, rising; the last one is open. A zone target (`Z2`) is the zone with this 1-based number.
 */
function zonesSchema() {
  return z
    .array(
      z
        .object({
          /** As the source names it, e.g. "Sweet Spot"; else the UI numbers the zone. */
          name: z.string().min(1).optional(),
          /** The upper bound (% FTP or bpm); absent only on the last, open zone. */
          upTo: z.number().positive().optional(),
        })
        .strict(),
    )
    .min(1)
    .max(10)
    .superRefine((zones, issues) => {
      zones.forEach((zone, index) => {
        const last = index === zones.length - 1;
        if (!last && zone.upTo === undefined) {
          issues.addIssue({
            code: 'custom',
            path: [index, 'upTo'],
            message: 'Only the last zone is open',
          });
        }
        const previous = zones[index - 1]?.upTo;
        if (zone.upTo !== undefined && previous !== undefined && zone.upTo <= previous) {
          issues.addIssue({
            code: 'custom',
            path: [index, 'upTo'],
            message: 'Upper bounds must rise',
          });
        }
      });
    });
}

/** Power zones; `upTo` in % FTP. */
export const powerZonesSchema = zonesSchema();
export type PowerZones = z.infer<typeof powerZonesSchema>;

/** Heart rate zones; `upTo` in bpm. */
export const heartRateZonesSchema = zonesSchema();
export type HeartRateZones = z.infer<typeof heartRateZonesSchema>;

/** The athlete profile of a source (ADR 0075): what ridrs needs, nothing more. */
export const athleteProfileSchema = z
  .object({
    /** Read only, from the provider. */
    name: z.string().min(1).optional(),
    /** W, indoor. */
    ftp: z.number().int().positive().optional(),
    /** kg */
    weight: z.number().positive().optional(),
    /** bpm */
    lthr: z.number().positive().optional(),
    /** bpm */
    maxHeartRate: z.number().positive().optional(),
    /** From the same source as the FTP (ADR 0082). */
    powerZones: powerZonesSchema.optional(),
    heartRateZones: heartRateZonesSchema.optional(),
    /**
     * s, read only, from the provider: the window for an FTP from sustained power (ADR 0172),
     * intervals.icu's `ftp_est_min_secs` of the Ride settings.
     */
    ftpEstimateSeconds: z.number().int().positive().optional(),
  })
  .strict();

export type AthleteProfile = z.infer<typeof athleteProfileSchema>;

/** The athlete profile as a data type: one source, chosen; written by `athlete.profile.update`. */
export const athleteProfileType = defineDataType('athlete.profile', athleteProfileSchema, {
  update: athleteProfileSchema.omit({ name: true, ftpEstimateSeconds: true }),
});

/** Topic `athlete.profile`, keyed by provider. */
export const athleteProfileState = athleteProfileType.topic;

/** A partial change of the chosen provider's profile (`key`: the provider); no name. */
export const athleteProfileUpdateService = athleteProfileType.writes.update;

/** The athlete as a ride uses it: only the values that change the ride, never the name. */
export const rideAthleteSchema = z
  .object({
    /** Where the values come from. */
    provider: providerIdSchema,
    ftp: z.number().int().positive().optional(),
    weight: z.number().positive().optional(),
  })
  .strict();

export type RideAthlete = z.infer<typeof rideAthleteSchema>;

/**
 * The athlete profile the next ride will be ridden with: an input, from the owner of the data
 * source choice at host start and after every change of the chosen profile. It never changes a
 * ride under way. A provider without values (an unavailable source) hands over none.
 */
export const athleteProfileChangedEvent = defineEvent('athlete.profile-changed', rideAthleteSchema);

export type AthleteProfileChangedPayload = z.infer<typeof athleteProfileChangedEvent.schema>;

/**
 * The athlete frozen for a ride: published by the activity session when a new session starts,
 * right before it runs and beside `activity.equipment`, and kept for the whole session. Not
 * published without a profile: then the physics keeps its defaults.
 */
export const activityAthleteEvent = defineEvent(
  'activity.athlete',
  z.object({ sessionId: z.string().min(1), athlete: rideAthleteSchema }).strict(),
);

export type ActivityAthletePayload = z.infer<typeof activityAthleteEvent.schema>;

/**
 * One zone gauge as the ride shows it (ADR 0142): the power or heart rate dial of the HUD with these
 * zones over its whole scale, for a preview off the ride. `value` is shown at its centre (the FTP or
 * LTHR by default) and lights the scale up to it, as in the ride; a value in the open last zone
 * lights the whole scale. Nothing is read from the bus.
 */
export const zoneGaugeCapability = defineUiCapability('ui.zone-gauge', {
  input: z
    .object({
      kind: z.enum(['power', 'heartRate']),
      athlete: athleteProfileSchema
        .pick({ ftp: true, lthr: true, maxHeartRate: true, powerZones: true, heartRateZones: true })
        .partial(),
      value: z.number().nonnegative().optional(),
    })
    .strict(),
});
