<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Trainer Control

What the feature does: [README](../../../README.md#trainer-control-gradient-virtual-gears-and-erg).

Decision D7 of Phase 8. A KICKR CORE with the Zwift Ride, on the Mac and on Android (directly and through the companion). Set the trainer's rider weight in the Wahoo app to about 75 kg (ridrs simulates 85 kg with the bike).

1. Ride the demo landscape in free ride. Check that the resistance follows the gradient and that gravel feels heavier.
2. Shift through all 24 gears at 90 rpm on the flat and note the power per gear (predicted: 81 W in gear 12, 163 W in gear 16, 342 W in gear 20; [ADR 0054](../../decisions/0054-trainer-load-and-virtual-gear-formula.md)).
3. ERG 150 → 250 W: the power settles within a few seconds at any cadence between 70 and 100 rpm.
4. Switch the trainer off and on again: control comes back without a restart.
5. Finish the ride and replay the recording: "identical".

Record the power per gear, the ERG settle times and anything the KICKR CORE refused (the device details and the `trainer-command-failed` diagnostics).
