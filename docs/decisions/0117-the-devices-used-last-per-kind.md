<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0117: The Devices Used Last per Kind

Status: accepted on 2026-11-28 (rules chosen by the maintainer). Amends [ADR 0054](0054-plugin-settings-and-remembered-devices.md): a link remembers the devices used last, not only one.

## Context

Since ADR 0054 a link remembers the one device that connected last, and after a restart only that device connects on its own. A rider with two devices of a kind (two heart-rate straps, say) is stuck: having used X, then Y while X was away, ridrs ignores X on the next start while Y is away, though X was the rider's own device too. The device details also know nothing of devices used before that no link sees now.

## Decision

- **Version 2 of the link's document** (`device-<kind>`): `{ forgotten, devices }`, the devices that connected last, the one used last first, at most ten (`REMEMBERED_DEVICES_MAX`), each by its link, its id on the link and its name. A document of version 1 is migrated: its device becomes the only one, "forgotten" stays forgotten.
- **Who connects on its own**, while the link holds no device and the device is not forgotten:
  - the device used last, at once, as soon as its link sees it;
  - otherwise the best device found waits five seconds (`USED_BEFORE_WAIT_MS`) for a device used later; then the one used last among those found connects;
  - with none of them found, the best device found connects, as on the very first start: seen directly first, then the strongest signal.
  - A device held is never swapped on its own: one lost is tried again over its link, as before.
- **Remembering**: the device that connected moves to the front; the eleventh drops out.
- **Remove** (forget) takes the held device out of the list and remembers "forgotten"; the others stay. As before, no device of the kind connects on its own until a device setup opens.
- **The status** (`device.status`, app state) names the three devices used last besides the current one (`usedBefore`), each with the id of the device found while a link sees it. The device details mark such a device among the devices found as "Used before"; one no link sees follows them as "Not in reach" and offers nothing. Neither count of devices found counts it.
- **Devices made of several parts** (the controller, [ADR 0089](0089-a-device-made-of-several-parts.md)) keep their format: each part's link remembers one device, and only it connects on its own (`onlyRemembered`).

## Consequences

- A rider who switches between devices of a kind gets one of them back without the device setup, unless all are away.
- With devices remembered, a device never used before connects five seconds later than before; the device used last connects as fast as before.
- Replays are unaffected: which device connects only decides which connection inputs arrive, and those are recorded.
