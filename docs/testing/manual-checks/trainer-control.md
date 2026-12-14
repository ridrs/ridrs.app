<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Trainer Control

How the feature came about: [Phase 8 trainer control](../../history.md#phase-8-trainer-control).

Decision D7 of Phase 8. A KICKR CORE with the Zwift Ride, on the Mac and on Android (directly and through the companion). Set the trainer's rider weight in the Wahoo app to about 75 kg (ridrs simulates 85 kg with the bike).

1. Ride the demo landscape in free ride. Check that the resistance follows the gradient and that gravel feels heavier.
2. Shift through all 24 gears at 90 rpm on the flat and note the power per gear (predicted: 81 W in gear 12, 163 W in gear 16, 342 W in gear 20; [ADR 0054](../../decisions/0054-trainer-load-and-virtual-gear-formula.md)).
3. ERG 150 → 250 W: the power settles within a few seconds at any cadence between 70 and 100 rpm.
4. Switch the trainer off and on again: control comes back without a restart.
5. Finish the ride and replay the recording: "identical".
6. With the trainer shifting over the Zwift protocol, shift through ten gears as fast as possible on a climb, several times. The resistance follows the last gear within a second. If the log says `trainer write stalled: connecting again`, the trainer shows `reconnecting` and is back within about 6 s, with the gear and the road of the ride ([ADR 0184](../../decisions/0184-newest-trainer-command-wins-and-reconnect-on-a-stalled-write.md)).

Record the power per gear, the ERG settle times, every stall and reconnect, and anything the KICKR CORE refused (the device details and the `trainer-command-failed` diagnostics).
