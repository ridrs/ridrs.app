@ui
Feature: Set up the ride HUD
  Background:
    Given the ridrs plugins "activity-session, metric-power, metric-cadence, metric-heart-rate, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-activity-screen, ui-debriefing, ride-summary, ui-hud-gauges, ui-widget-workout, profile-local" together with a test device plugin "test-device"
    And the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I open the tab "HUD"

  Scenario: The three choices, scale windows and markers reach the next ride even after restart
    When I choose "speed" for the HUD field "Left"
    And I choose "power" for the HUD field "Middle"
    And I choose "cadence" for the HUD field "Right"
    And I set the HUD scale "Power" from 100 to 400
    And I set the HUD scale "Cadence" from 60 to 120
    And I set the HUD scale "Heart rate" from 90 to 180
    And I press "Red FTP marker"
    And I press "Ride averages"
    Then the HUD dial "power" spans 100 to 400
    And the power gauge marks no FTP
    When ridrs restarted
    And I reload the UI
    And I start a free ride
    And the physics reports step 372350 at a speed of 8.5 m/s after 12340 m
    And "test-device" publishes a power measurement of 480 W from device "trainer-1"
    And "test-device" publishes a cadence measurement of 92 rpm from device "trainer-1"
    Then the HUD fields read "30.6 km/h, 480 W, 92 rpm" in order
    And the HUD dial "power" spans 100 to 400
    And the HUD dial "cadence" spans 60 to 120
    And the HUD dial "heart-rate" spans 90 to 180
    And the power gauge shows "480" "W"
    And the power gauge marks no FTP
    And the power gauge shows no average

  Scenario: Invalid bounds keep the previous window and reset restores the automatic scales
    When I set the HUD scale "Cadence" from 50 to 110
    And I set the HUD scale "Cadence" from 50 to 40
    Then the HUD explains the invalid scale
    And the HUD dial "cadence" spans 50 to 110
    When I press "Reset HUD"
    Then the HUD dial "cadence" spans 0 to 150
    And the power gauge marks the FTP at 250 on its scale

  Scenario: A flat list has no repeat headers and can omit the countdown and progress ring
    When I press "All steps"
    And I press "Step progress ring"
    And I press "3-2-1 countdown"
    And I press Back
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 5 of the workout
    And 237 seconds go by
    Then the HUD shows ten individual steps without a progress ring
    And the workout HUD counts nothing down
    And the workout HUD shows the current step "0:03 288 W" on one line

  Scenario: Two levels track the current round and remaining time in both blocks
    When I press "Two levels"
    And I press Back
    And a ride with the nested workout "Over-Under & Micro-Bursts" starts for an athlete with an FTP of 250 W
    And the workout player reports step 15 of the workout
    And 8 seconds go by
    Then the HUD has active repeat headers "2:42 2/2, 0:42 3/4" in order
    And the workout HUD shows the current step "0:12 350 W" on one line

  Scenario: The FTP can stay visible together with the workout target
    When I press "Keep FTP visible during intervals"
    And I press Back
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 1 of the workout
    Then the power gauge marks the target at 288 on its scale
    And the power gauge marks the FTP at 250 on its scale

  Scenario: Choosing a metric already displayed swaps positions and missing readings stay blank
    When I choose "distance" for the HUD field "Left"
    And I choose "percentFtp" for the HUD field "Right"
    And I press Back
    And I start a free ride
    And the physics reports step 7500 at a speed of 5 m/s after 300 m, rolling since step 1500
    Then the HUD fields read "0.30 km, 1:00, – %" in order
    When "test-device" publishes a power measurement of 200 W from device "trainer-1"
    Then the HUD fields read "0.30 km, 1:00, 80 %" in order

  Scenario: Changing the HUD during a ride keeps the ride running and its average intact
    When I press Back
    And I start a free ride
    And "test-device" publishes a power measurement of 200 W from device "trainer-1"
    Then the power gauge shows the average "200"
    When I press "Menu"
    And I press "Settings"
    And I open the tab "HUD"
    And I choose "power" for the HUD field "Left"
    And I set the HUD scale "Power" from 120 to 360
    And I press Back
    And I press "Back to ride"
    And the physics reports step 7500 at a speed of 5 m/s after 300 m, rolling since step 1500
    And 1 second goes by
    And "test-device" publishes a power measurement of 240 W from device "trainer-1"
    Then the latest "activity.state-changed" event has the state "running"
    And the HUD fields read "240 W, 0.30 km, 18.0 km/h" in order
    And the HUD dial "power" spans 120 to 360
    And the power gauge shows the average "220"
