# SPDX-License-Identifier: AGPL-3.0-or-later
@ui @training
Feature: Inspect a completed ride from either calendar

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, history-ridrs, metric-power, metric-heart-rate, metric-cadence, workout-player, control-erg, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-activity-screen, ui-debriefing, ui-settings, ui-area-training, ui-area-me, profile-local, planner-intervals-icu, ui-training-plan, ui-next-ride" together with the simulated intervals.icu
    And the briefing fixture routes are installed
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the main screen is 1400 px wide

  @fake-timers
  Scenario: Inspect four synchronized tracks and a personal best and export a saved ride
    Given the ride history save dialog is installed
    And the host has started
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers power 150 W every 1 s and heart rate 140 bpm every 1 s for 20 seconds
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    And I press "Training"
    And I press "Analyse Ride"
    Then the ride analysis shows four tracks with a shared cursor and a 5 second record of 150 W
    When the automatic FIT copy is missing
    And I press "Export FIT"
    Then the saved FIT is a cycling activity with power 150 W
    When I press Back
    Then the calendar day "Wednesday" shows "Ride" as done
    And the focus is on "Analyse Ride"

  @fake-timers
  Scenario Outline: Select a recorded interval and repeat the original workout and route with <action>
    Given the secret store holds a token for intervals.icu
    And intervals.icu plans "Tempo" on "2026-11-04" with the steps:
      | step   | duration | power |
      | warmup | 10m      | 80%   |
    And the host has started
    And the ridrs UI is shown
    When I move the focus to "Start next ride"
    And I press Enter
    And I move the focus to "Short loop"
    And I press Enter
    And I press Enter
    And I press Enter
    And "test-device" delivers power 190 W every 1 s and heart rate 140 bpm every 1 s for 20 seconds
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    Then the "main" screen is shown
    When I press "Training"
    And I press "Open large calendar"
    And I press "Analyse Tempo"
    Then I can highlight the interval with target 200 W and actual 190 W
    When I press "<action>"
    Then the "briefing" screen is shown
    And the briefing shows the route "<route>"
    And the briefing shows the workout "<workout>"

    Examples:
      | action       | route      | workout    |
      | Ride again   | Short loop | Tempo      |
      | Route only   | Short loop | No workout |
      | Workout only | Free ride  | Tempo      |

  Scenario: A provider summary has no invented sensor readings
    Given intervals.icu has done:
      | date       | type | name        | duration | load |
      | 2026-11-02 | Ride | Monday Spin | 1h       | 75   |
    And the secret store holds a token for intervals.icu
    And the host has started
    And the ridrs UI is shown
    When I press "Training"
    And I press "Analyse Monday Spin"
    Then the page says "Only the provider summary is available for this ride."
    And the page says "75 TSS"

  @fake-timers
  Scenario: Follow the recorded route from the shared time cursor without map tiles
    Given the host has started
    And the ridrs UI is shown
    When I start a free ride
    And the landscape reports a position at 0 metres
    And "test-device" delivers power 150 W every 1 s and heart rate 140 bpm every 1 s for 5 seconds
    And the landscape reports a position at 50 metres
    And "test-device" delivers power 150 W every 1 s and heart rate 140 bpm every 1 s for 5 seconds
    And the landscape reports a position at 100 metres
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    And I press "Training"
    And I press "Analyse Ride"
    Then the route marker follows the time cursor between recorded positions
    When I press "Expand map"
    Then the route map is expanded
    When I press "Shrink map"
    Then the route map is compact
