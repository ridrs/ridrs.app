<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Climbs and Descents

What the feature does: [README](../../../README.md#climbs-and-descents-extended-physics).

Check (run the app with `tauri dev` or `tauri android dev`, see [the native app](../../../README.md#the-native-app-start-a-ride-and-see-power-and-cadence)) with a real smart trainer, or with the developer companion's simulated trainer, on the demo course:

- At about 200 W the gradient shows 0.0 % for about 3.7 minutes, then **5.0 %**. Within a few seconds the speed drops from about 34 to about 15 km/h.
- After the climb and 500 m of flat, the gradient shows **-5.0 %** and the speed rises towards about 58 km/h.
- Stop pedalling on the descent: the rider keeps rolling. Stop on the climb: the rider comes to rest and stays there.
- From 500 m the road turns to gravel (a lighter brown) and the speed on the flat drops by about 2 km/h; from 1 km it is asphalt again, and so on every 500 m. The climb and the descent cross gravel too.

Record the platform and the power source, the speed on each segment, and whether the jump at the segment boundaries feels acceptable. Without hardware a short climb runs in `tests/features/apps/ride-a-climb.feature` with the `simulated-trainer` and `short-climb` fixtures.
