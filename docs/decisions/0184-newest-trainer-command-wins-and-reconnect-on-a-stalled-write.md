<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0184: The Newest Trainer Command Wins, and a Stalled Write Reconnects

Status: proposed on 2026-12-13, on the maintainer's request after the Amalfi ride of the same day.

## Context

On the ride of 2026-12-13 (Amalfi, KICKR CORE over this Mac's Bluetooth, the trainer shifting over the Zwift protocol) the rider shifted ten gears down within 8 seconds on a climb of about 3.5 %. From then on no write reached the trainer any more:

- macOS stopped sending writes without response (`canSendWriteWithoutResponse` stayed false and `peripheralIsReadyToSendWriteWithoutResponse` never came). `btleplug` 0.13.5 queues such a write until that callback, and keeps it in its queue when the caller gives up.
- `blec` 0.18 runs one GATT operation of a device at a time (its `gatt_lock`), each with a 10-second timeout. Every write therefore waited 10 s and failed: the recording shows one `device.raw-write-failed` every 10.0 s from 604 s on.
- The link (`@ridrs/ble-peripheral`) handed every write to the central at once, without waiting for the one before. The trainer plugin sends up to four commands a second (shifts, gradient, freewheel ramp), so about 250 writes piled up behind the stalled one. Writes to the FTMS control point (ERG, with response) waited in the same line: from 715 s to 806 s none of them got an answer.
- The trainer kept the load of the last write it got (a ratio of about 2 to 2.7): the rider pushed 180 to 300 W at 52 rpm in what the app showed as the lightest gear. Reconnecting by hand at 806 s failed all 252 waiting writes at once; after it every command was answered and ERG held its targets to the watt.

Commands to a trainer are states, not messages: only the newest gear, gradient or target power matters, and one sent late is wrong, not merely late.

## Decision

1. **One write at a time, the newest of each kind waiting.** The link writes to a connection one write after another. A write may name a kind (`latest` in the link's write options); a waiting write of the same kind is dropped for it, and the new one waits at the end of the line, so the last command the trainer gets is the last one sent. Writes without a kind (request control, start, the Zwift handshake) all go, in order.
2. **The trainer plugin names its kinds.** The FTMS load commands (simulation and target power) share one kind, as the trainer is in one mode or the other; the Zwift road (`zwift-simulation`) and the Zwift gear and masses (`zwift-physical`) have a kind each.
3. **A write that hangs drops the connection.** When a write has not settled after 5 seconds, the link takes the connection for lost: it ends it and connects again with its backoff, as after a loss (`reconnecting`, then `connected`). The writes waiting behind are dropped; the device plugin sends its current state on the new connection, as after any reconnect. The hanging write reports one `device.raw-write-failed` ("write stalled"), at the stall or when the central fails it, whichever comes first, and never twice.
4. The rule holds for every device of the link (trainer, Zwift Ride controller): no device of ridrs needs a write that takes 5 seconds.

`device.raw-write` is still published for every write when it is asked for, dropped ones too: the recording shows what the app wanted, and a replay, which has no connection, is unchanged.

## Consequences

- A stall like the one of 2026-12-13 costs about 6 seconds (5 s to notice, 1 s of backoff) instead of minutes, and needs no action by the rider.
- After a burst of shifts the trainer gets the last gear at once instead of each one in turn.
- A real loss and a stalled link look the same to the rider: the device status says `reconnecting`.
- Why macOS stopped sending is not known. The burst of writes is the likely trigger; the pacing of the trainer plugin (at most 4 urgent commands a second, ADR 0056) is unchanged.
- Scenarios: `tests/features/devices/trainer-write-stall.feature`. The BLE simulator can hold the writes of a connection (`holdWrites`, `releaseWrites`).

## Open

- Whether `blec` should cancel a timed-out write in `btleplug`'s queue, or poll `canSendWriteWithoutResponse`, upstream.
- A manual check on the Mac: a ride with fast shifting over the Zwift protocol, watching for `trainer write stalled` in the log.
