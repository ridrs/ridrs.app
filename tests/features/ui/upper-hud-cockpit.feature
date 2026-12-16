@ui
Feature: The upper HUD forms a flat, lean frosted cockpit without nested boxes or double padding
  The three HUD panels along the top of the activity screen — the workout player at the top left,
  the central telemetry with its current-segment section at the top centre, and the route navigator
  at the top right — share one flat, lean visual language:
  - One flat translucent frosted glass sheet per panel (`backdrop-filter` and translucent fill) with
    the shared 12 px radius (`--ridrs-radius`) and no nested boxes, recessed chart wells or inner
    capsules.
  - Explicit, readable labels (`>= 11 px`) on every central HUD metric in snippet, summit and
    workout modes, aligned on a single outer padding grid without double padding.
  - Full-bleed map and elevation profile in the route box (`padding: 0`), and frameless elevation
    profiles whose vertical gradient mask fades cleanly to transparent (`stop-opacity="0"`) at the
    base, with the rider dot riding directly on the elevation curve.
  - Flat, borderless interval rows in the workout player on a single horizontal padding grid, with
    one high-contrast text layer on the active step.

  Background:
    Given the ridrs plugins "activity-session, metric-power, metric-cadence, ui-main-screen, ui-activity-screen, ui-hud-gauges, ui-widget-workout, profile-local" together with a test device plugin "test-device"
    And the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the route box fixture route is installed
    And the host has started
    And the ridrs UI is shown

  Scenario: All three upper HUD panels are flat translucent glass with no nested boxes or double padding
    Given a ride with the workout "VO2max 5×4" on the route "hill" starts for an athlete with an FTP of 250 W
    When the workout player reports step 1 of the workout
    Then the upper HUD panel "widget-workout" is translucent glass with radius "var(--ridrs-radius)"
    And the upper HUD panel "ride-facts" is translucent glass with radius "var(--ridrs-radius)"
    And the upper HUD panel "route-box" is translucent glass with radius "var(--ridrs-radius)"
    And the route box bleeds its map and profile edge-to-edge with zero outer padding and no inner rounded frames
    And the workout HUD aligns its header, entries and footer flush on one right edge without double outer padding

  Scenario: During a workout step every central segment column has its own readable label on a flat transparent section
    Given a ride with the workout "VO2max 5×4" on the route "hill" starts for an athlete with an FTP of 250 W
    When the workout player reports step 1 of the workout
    And 60 seconds go by
    Then the central HUD segment section sits flat without a nested background fill
    And the central HUD metric "segment-workout-time" carries the label "Step"
    And the central HUD metric "segment-workout-power" carries the label "Target"
    And the workout segment shows no target cadence
    And the workout HUD footer shows the step position without a label
    And the active workout HUD row renders a single text layer without split-fill duplication

  Scenario: On hilly terrain profiles are frameless, fade to transparent and carry no nested capsules
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the physics reports a road gradient of 4.5 % at 5 m/s after 300 m
    And the world reports the rider at 46.0027, 7.0000 and altitude 112 m after 300 m
    Then the central HUD metric "segment-gradient" carries the label "Gradient" at least 11 px high
    And the central HUD metric "segment-elevation" carries the label "Elev" at least 11 px high
    And the central segment profile sits directly in the segment section without a wrapper box and fades to transparent
    And the route profile fades its terrain to transparent and places the rider dot on the elevation curve
    And the route distance readout is flat text without a backing capsule

  Scenario: Approaching a categorised summit labels both gradient and climb gain without nested pills
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "pass"
    When the physics reports a road gradient of 8.0 % at 10 m/s after 930 m
    And the world reports the rider at 46.0084, 7.0000 and altitude 173 m after 930 m
    Then the central HUD metric "segment-gradient" carries the label "Gradient" at least 11 px high
    And the central HUD metric "segment-climb" carries the label "Climb" at least 11 px high
    And the summit header items are flat text without pill backgrounds

  Scenario: The live centre coaches cadence while the left player owns time and power
    Given a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 1 of the workout
    And 60 seconds go by
    When "test-device" publishes a cadence measurement of 82 rpm from device "trainer-1"
    Then the workout HUD shows the current step "3:00 288 W" on one line
    And the centre gives just the cue "Spin faster" with "95–105 rpm"
    And 1 second goes by
    When "test-device" publishes a cadence measurement of 100 rpm from device "trainer-1"
    Then the centre gives no workout cue
    And the cadence gauge marks no target on its scale
    When "test-device" publishes a power measurement of 160 W from device "trainer-1"
    Then the centre gives just the cue "Add power" with "+130 W"
    And 1 second goes by
    When "test-device" publishes a cadence measurement of 110 rpm from device "trainer-1"
    Then the centre gives just the cue "Spin slower" with "95–105 rpm"
    And the cadence gauge marks the target from 95 to 105 on its scale
    When the workout player reports the workout "halted"
    Then the centre gives no workout cue

  Scenario: The upcoming effort change accounts for intensity, repeats and the last recovery
    Given a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 2 of the workout
    And the workout's intensity changes to 110 %
    When 232 seconds go by
    Then the centre gives just the cue "Next effort" with "+179 W"
    When the workout player reports step 10 of the workout
    And 232 seconds go by
    Then the centre gives just the cue "Workout ends" with "8 s"

  Scenario: A power-only step gives a correction to the target, without an empty cadence column
    Given a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 2 of the workout
    And 30 seconds go by
    When "test-device" publishes a power measurement of 160 W from device "trainer-1"
    Then the centre gives just the cue "Ease off" with "−35 W"

  Scenario: The clockwise trail and active row tint follow the same step
    Given a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 1 of the workout
    When 60 seconds go by
    Then the trail and row tint match the current step colour at 25 %
    When the workout's intensity changes to 110 %
    Then the trail and row tint match the current step colour at 25 %
    When the workout player reports step 2 of the workout
    Then the trail and row tint match the current step colour at 0 %
    When the workout player reports the workout "halted"
    And 30 seconds go by
    Then the trail and row tint match the current step colour at 0 %

  Scenario: A watt step without ride FTP keeps the neutral row colour on the trail
    Given a ride with the workout "VO2max 5×4" starts for an athlete without an FTP
    And the workout player reports step 1 of the workout
    When 120 seconds go by
    Then the trail and row tint match the current step colour at 50 %
