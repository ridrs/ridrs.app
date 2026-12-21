@ui @training @structured-workouts @fake-timers
Feature: A built-in workout is switched to at the length the rider chooses in the ride menu
  The workout choice of the ride menu (ADR 0108) lists the built-in workouts at their usual
  length. For a template (ADR 0174) the row "Duration" stands beside Confirm: Enter starts
  adjusting, Up and Down change the length, and Confirm loads the workout at that length into
  the ride. The change enters the bus as a ride input, so a replay rides the same steps. A
  workout of one length, and a planned one, have no such row. Everything works with the arrows,
  Enter and Back alone (AGENTS.md rule 12).

  Here intervals.icu, the browser and the secret store are simulated. It is Wednesday 4 November
  2026.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, workout-player, control-erg, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-activity-screen, ui-debriefing, ride-summary, ui-hud, ui-widget-workout, ui-workout-chart, ui-settings, ui-area-me, profile-local, library-ridrs, planner-intervals-icu, ui-training-plan, ui-next-ride" together with the simulated intervals.icu
    And the briefing fixture routes are installed
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the secret store holds a token for intervals.icu

  Scenario: Switching to a built-in workout at a shorter length, verified on replay
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers only power 200 W every 0.25 s for 10 seconds
    And I press "Menu"
    And I press "Workout"
    And I press "Sweet Spot 3×12"
    Then the workout choice offers the duration "63 min"
    When I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down"
    And I press the arrow key "Down"
    And I press Enter
    Then the workout choice offers the duration "55 min"
    When I move the focus to "Confirm"
    And I press Enter
    Then the debriefing shows "Sweet Spot 3×11"
    When I press "Back to ride"
    Then the workout HUD shows the name "Sweet Spot 3×11"
    And the latest workout request names the library workout "sweet-spot-3x12" at 55 min
    When I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    And the recording is replayed
    Then the replay is identical

  Scenario: A workout of one length has no duration to choose
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Workout"
    And I press "FTP Ramp Test"
    Then the workout choice has no duration to choose

  Scenario: Find a workout by two parts of its name during a ride
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Workout"
    And I type "3x12 sweet" into "Search workouts"
    And I press "Sweet Spot 3×12"
    Then the workout choice offers the duration "63 min"
