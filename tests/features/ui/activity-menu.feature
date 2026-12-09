@ui @training @structured-workouts @fake-timers
Feature: Loading and switching workouts and routes in the activity menu
  During a ride the rider opens the ride menu with Menu to load a workout into a free ride,
  switch to another workout, clear the active workout, or switch to another downloaded route
  (ADR 0108). The workout and the route are one card each that opens its choice (ADR 0147). Every choice enters the simulation bus as a ride input, so the HUD and trainer targets
  follow at once and a replay of the recorded ride reproduces the exact targets and states.

  Here intervals.icu, the browser and the secret store are simulated. It is Wednesday 4 November
  2026.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, workout-player, control-erg, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-activity-screen, ui-debriefing, ride-summary, ui-hud, ui-widget-workout, ui-workout-chart, ui-settings, ui-area-me, profile-local, planner-intervals-icu, ui-training-plan, ui-next-ride" together with the simulated intervals.icu
    And the briefing fixture routes are installed
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the secret store holds a token for intervals.icu

  Scenario: Loading, switching and clearing a workout from the activity menu, verified on replay
    Given intervals.icu plans "Sweet Spot 2x5" on "2026-11-04" with the steps:
      | step     | duration | power |
      | warmup   | 1m       | 50%   |
      | interval | 1m       | 90%   |
    And intervals.icu also plans "Tempo Spin" on "2026-11-05" with the steps:
      | step     | duration | power |
      | interval | 2m       | 80%   |
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers only power 200 W every 0.25 s for 10 seconds
    And I press "Menu"
    Then the debriefing shows "No workout"
    When I press "Workout"
    And I press "Sweet Spot 2x5"
    And I press "Confirm"
    Then the debriefing shows "Sweet Spot 2x5"
    And the focus is on "Workout"
    When I press "Back to ride"
    Then the workout HUD shows the name "Sweet Spot 2x5"
    And the latest target power is 125 W
    When "test-device" delivers only power 200 W every 0.25 s for 65 seconds
    Then the workout HUD shows the step "2/2"
    And the latest target power is 225 W
    When I press "Menu"
    Then the ride performance chart draws "target power"
    When I press "Workout"
    And I press "Tempo Spin"
    And I press "Confirm"
    And I press "Back to ride"
    Then the workout HUD shows the name "Tempo Spin"
    And the workout HUD shows the step "1/1"
    And the latest target power is 200 W
    When I press "Menu"
    And I press "Workout"
    And I press "No workout"
    And I press "Confirm"
    And I press "Back to ride"
    Then the workout HUD is not shown
    And the latest target power is off
    When I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    And the recording is replayed
    Then the replay is identical
    And the replay compared every "trainer.target-power" event of the ride, and there was at least one
    And the replay compared every "workout.step-changed" event of the ride, and there was at least one

  Scenario: Switching to another route and back to a free ride from the activity menu
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    Then the debriefing shows "Free ride"
    When I press "Route"
    And I press "All"
    Then the route choice "Not here yet" in the activity menu is disabled
    When I press "Short loop"
    And I press "Confirm"
    Then the debriefing shows "Short loop"
    When I press "Back to ride"
    Then the ride takes place on the landscape "fixture-briefing/landscape" along the route "short-loop"
    When I press "Menu"
    And I press "Route"
    And I press "Long coast"
    And I press "Confirm"
    And I press "Back to ride"
    Then the ride takes place on the landscape "fixture-briefing/landscape" along the route "long-coast"
    When I press "Menu"
    And I press "Route"
    And I press "Free ride"
    And I press "Confirm"
    And I press "Back to ride"
    Then the ride has no world
    When I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    And the recording is replayed
    Then the replay is identical

  Scenario: The activity menu and the delete confirmation speak German
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    And I start a free ride
    And I press "Menu"
    Then the debriefing shows "Aktivitätsmenü"
    And the debriefing offers "Zurück zur Fahrt" and "Fahrt beenden"
    And the page offers a "Workout" button
    And the page offers a "Strecke" button
    When I press "Fahrt beenden"
    Then the debriefing shows "Fahrt beendet"
    And the debriefing offers "Speichern & hochladen" and "Löschen"
    When I press "Löschen"
    Then the debriefing shows "Bist du sicher?"
    And the debriefing offers "Ja" and "Nein"
