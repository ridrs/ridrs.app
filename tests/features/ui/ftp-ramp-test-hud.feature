@ui @structured-workouts @fake-timers
Feature: The HUD counts the ramp test's FTP up and shows the result large when the rider stops
  During a ride whose workout is an FTP ramp test (ADR 0173), a row below the top-centre ride facts shows
  the test from the ramp's first step on. First it shows the step and its target only: the FTP the
  rider would have if they stopped in the first steps says nothing. Once that FTP reaches 75 % of
  the FTP the ride is ridden with (without one, from the third step), the tile counts it up every
  second, with the difference to the ride's FTP (green once above). When the workout player ends
  the ramp, the result fills the screen over the ride: the FTP, the FTP so far and the gain, until
  the rider presses Enter or Back; the cool-down goes on beneath it. The tile then keeps the
  result. A ride without a ramp test shows neither.

  Background:
    Given the workout "Ramp" for the workout player:
      | duration | target |
      | 2 min    | 100 W  |
      | 1 min    | 150 W  |
      | 1 min    | 170 W  |
      | 1 min    | 190 W  |
      | 1 min    | 210 W  |
      | 1 min    | 230 W  |
      | 1 min    | 250 W  |
      | 1 min    | 270 W  |
      | 5 min    | 100 W  |
    And the workout "Ramp" is an FTP ramp test from its step 2
    And the workout player runs with the ridrs plugins "activity-session, workout-player, control-erg, metric-power, metric-cadence, ftp-detection, ui-main-screen, ui-activity-screen, ui-hud-gauges, ui-widget-power, ui-widget-cadence, ui-widget-ftp-estimate" and a test device
    And the host has started
    And the next ride is ridden with an FTP of 140 W
    And the ridrs UI is shown

  Scenario: The tile shows the step first, then counts the FTP up, then keeps the result
    When the rider starts a ride with the workout "Ramp"
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 60 seconds
    Then the HUD shows no FTP estimate
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 70 more seconds
    Then the FTP tile on the HUD shows "Ramp test", the target "150 W" and "Step 1/7", without an FTP
    And the FTP estimate sits inside the top-centre ride facts
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 200 more seconds
    Then the FTP estimate on the HUD reads "Live FTP", "150 W", "+10 W" and "Step 4/7"
    And the FTP estimate sits inside the top-centre ride facts

  Scenario: Stopping fills the screen with the result until Enter
    When the rider starts a ride with the workout "Ramp"
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 5 more seconds
    Then the ramp test's result fills the screen: "150 W", "Your FTP so far: 140 W" and "+10 W"
    And the focus is on "Continue"
    When I press Enter
    Then the ramp test's result does not fill the screen
    And the FTP estimate on the HUD reads "Ramp test result", "150 W", "+10 W" and "Step 4/7"
    And the FTP estimate sits inside the top-centre ride facts

  Scenario: Back closes the result as well
    When the rider starts a ride with the workout "Ramp"
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 5 more seconds
    Then the focus is on "Continue"
    When I press Back
    Then the ramp test's result does not fill the screen

  Scenario: A ride without a ramp test shows no tile
    When the rider starts a ride without a workout
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 60 seconds
    Then the HUD shows no FTP estimate

  Scenario: Switching into a ramp test during a ride shows the live FTP on the HUD
    Given the workout "Easy pre-ride" for the workout player:
      | duration | target |
      | 10 min   | 100 W  |
    When the rider starts a ride with the workout "Easy pre-ride"
    And "test-device" delivers power 100 W and cadence 90 rpm every 1 s for 60 seconds
    Then the HUD shows no FTP estimate
    When the rider switches the ride's workout to "Ramp"
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 more seconds
    Then the FTP estimate on the HUD reads "Live FTP", "150 W", "+10 W" and "Step 4/7"
    And the FTP estimate sits inside the top-centre ride facts
    When "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 5 more seconds
    Then the ramp test's result fills the screen: "150 W", "Your FTP so far: 140 W" and "+10 W"
