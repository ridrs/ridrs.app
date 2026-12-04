@phase-8 @ui
Feature: A debug HUD of the trainer's control during a ride
  To tune the trainer's feel, the activity screen shows what ridrs tells the trainer: whether it
  controls it and in which mode, the last command it sent (the ERG target, or the simulation
  parameters: gradient, rolling resistance, wind resistance, wind speed), the virtual gear, and
  the gradient of the road next to the gradient the trainer simulates with the virtual gear. It
  only reads events; it never takes the focus, so it changes no ride control. It is hidden at
  first; the key D shows and hides it.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-activity-screen, ui-hud, ui-debug-trainer, control-virtual-gears" together with a test device plugin "test-device"
    And the host has started
    And the ridrs UI is shown
    And I start a free ride
    And I press the key "d"

  Scenario: The debug HUD sits at the bottom right, right above the ride's buttons
    Then the trainer debug HUD sits at the bottom right, right above the ride's buttons

  Scenario: Without a trainer the debug HUD shows dashes
    Then the trainer debug HUD shows "Mode" "–"
    And the trainer debug HUD shows "Command" "–"

  Scenario: The debug HUD shows the control and the mode
    When "test-device" reported the control "granted" of its trainer in the mode "simulation"
    Then the trainer debug HUD shows "Mode" "simulation (granted)"

  Scenario: The debug HUD shows the ERG target
    When "test-device" reported the control "granted" of its trainer in the mode "erg"
    And "test-device" sent its trainer the target power 150 W
    Then the trainer debug HUD shows "Mode" "ERG 150 W (granted)"
    And the trainer debug HUD shows "Command" "target 150 W"

  Scenario: The debug HUD shows the simulation parameters sent last
    When "test-device" sent its trainer the simulation gradient 0.045, crr 0.004, cw 0.51 and wind 0
    Then the trainer debug HUD shows "Command" "grade 4.50 % · Crr 0.0040 · CW 0.510 kg/m · wind 0.0 m/s"

  Scenario: The debug HUD shows the virtual gear
    Then eventually the trainer debug HUD shows "Gear" "12 / 24 · ratio 2.12"

  Scenario: The debug HUD shows the road's gradient and the one the trainer simulates
    When the physics reports a road gradient of 0.03 and a trainer gradient of 0.045 in gear 12
    Then the trainer debug HUD shows "Gradient" "road 3.00 % → trainer 4.50 %"

  Scenario: The debug HUD never takes the focus
    Then the trainer debug HUD has nothing focusable

  Scenario: D hides and shows the debug HUD
    When I press the key "d"
    Then the trainer debug HUD is not shown
    When I press the key "d"
    Then the trainer debug HUD shows "Command" "–"

  Scenario: The debug HUD has no rows of the trainer's own shifting until the rider chose it
    When "test-device" reported the control "granted" of its trainer in the mode "simulation"
    Then the trainer debug HUD has no row "Shifting"

  Scenario: The debug HUD shows how far the trainer's own shifting is
    When "test-device" reported the control "granted" of its trainer in the mode "zwift-simulation" with the shifting chosen "trainer", active "trainer" and Zwift "ready"
    Then the trainer debug HUD shows "Shifting" "chosen trainer · active trainer · zwift ready"
    And the trainer debug HUD shows "Mode" "zwift-simulation (granted)"

  Scenario: The debug HUD shows the Zwift commands and what the trainer reports
    When "test-device" reported the control "granted" of its trainer in the mode "zwift-simulation" with the shifting chosen "trainer", active "trainer" and Zwift "ready"
    And "test-device" sent its trainer the Zwift gear ratio 2.4286 and the masses 75 kg and 10 kg
    And "test-device" heard Zwift riding data of 180 W, 90 rpm and the raw speed 2754 read as "km/h" from its trainer
    Then the trainer debug HUD shows "Zwift" "sent ratio 2.4286 · 85.0 kg · trainer 180 W · 90 rpm · raw speed 2754"
    And the trainer debug HUD shows "Trainer speed" "Zwift, read as km/h (read as km/h, estimate 7.6 m/s)"

  Scenario: The debug HUD shows a packet it does not know, with its bytes
    When "test-device" reported the control "granted" of its trainer in the mode "zwift-simulation" with the shifting chosen "trainer", active "trainer" and Zwift "ready"
    And "test-device" heard the unknown Zwift packet "2a0803" from its trainer
    Then the trainer debug HUD shows "Zwift" "packet 0x2a 2a0803"

  Scenario: The debug HUD has no freewheel row while the option is off
    When the physics reports a road gradient of 0.03 and a trainer gradient of 0.045 in gear 12
    Then the trainer debug HUD has no row "Freewheel"

  Scenario: The debug HUD shows the freewheel, the pedals against the ride, and the command
    When "test-device" sent its trainer the simulation gradient -0.1, crr 0.004, cw 0.51 and wind 0
    And the physics reports the freewheel "freewheel" at the load 0 %, pedals at 12 km/h and the ride at 50 km/h
    Then the trainer debug HUD shows "Freewheel" "freewheel · load 0 % · pedals 12.0 vs ride 50.0 km/h · command -10.00 %"

  Scenario: The debug HUD shows the ramp of the load
    When the physics reports the freewheel "engaged" at the load 40 %, pedals at 48 km/h and the ride at 50 km/h
    Then the trainer debug HUD shows "Freewheel" "engaged · load 40 % · pedals 48.0 vs ride 50.0 km/h · command –"

  Scenario: The debug HUD has no compensation row while the option is off
    When "test-device" reported the control "granted" of its trainer in the mode "simulation"
    Then the trainer debug HUD has no row "Compensation"

  Scenario: The debug HUD shows whether the compensation is active, the acceleration it works on and what it adds
    When "test-device" reported the control "granted" of its trainer in the mode "simulation" with the inertia compensation on
    Then the trainer debug HUD shows "Compensation" "active · filtered 0.6 m/s² · adds +1.2 %"
