@ui @structured-workouts @fake-timers
Feature: The HUD shows the FTP the rider would have if they stopped the ramp test now
  During a ride whose workout has a ramp (ADR 0172), a tile in the HUD's widget row shows, from the
  ramp's first step on, the FTP the rider would have if they stopped now, the difference to the FTP
  the ride is ridden with (green once above) and the step. Once the ramp ended, it shows the
  result. A ride without a ramp shows no tile.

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
    And the workout player runs with the ridrs plugins "activity-session, workout-player, control-erg, metric-power, metric-cadence, ftp-detection, ui-main-screen, ui-activity-screen, ui-hud, ui-widget-power, ui-widget-cadence, ui-widget-ftp-estimate" and a test device
    And the host has started
    And the next ride is ridden with an FTP of 140 W
    And the ridrs UI is shown

  Scenario: The tile follows the ramp and keeps its result
    When the rider starts a ride with the workout "Ramp"
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 60 seconds
    Then the HUD shows no FTP estimate
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 270 more seconds
    Then the FTP estimate on the HUD reads "FTP if you stop now", "150 W", "+10 W" and "Step 4/7"
    When "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 30 more seconds
    Then the FTP estimate on the HUD reads "Ramp test result", "150 W", "+10 W" and "Step 4/7"

  Scenario: A ride without a ramp shows no tile
    When the rider starts a ride without a workout
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 60 seconds
    Then the HUD shows no FTP estimate
