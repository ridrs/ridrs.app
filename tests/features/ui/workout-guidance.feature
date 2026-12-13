@ui @structured-workouts @fake-timers
Feature: The workout player's ERG changes guide the centre
  Scenario: A ramp shows the moving target, a steady ERG effort leaves the rider alone
    Given the workout "Build" for the workout player:
      | duration | target         |
      | 1 min    | 100 W to 220 W |
      | 1 min    | 160 W          |
    And the workout player runs with the ridrs plugins "activity-session, workout-player, control-erg, metric-power, metric-cadence, ui-main-screen, ui-activity-screen, ui-hud-gauges, ui-widget-workout, profile-local" and a test device
    And the host has started
    And the next ride is ridden with an FTP of 250 W
    And the ridrs UI is shown
    When the rider starts a ride with the workout "Build"
    And "test-device" delivers power 180 W and cadence 90 rpm every 1 s for 30 seconds
    Then the centre gives just the cue "Ramping up" with "160 W"
    When "test-device" delivers power 180 W and cadence 90 rpm every 1 s for 25 more seconds
    Then the centre gives just the cue "Next effort" with "−60 W"
    When "test-device" delivers power 180 W and cadence 90 rpm every 1 s for 15 more seconds
    Then the centre gives no workout cue
