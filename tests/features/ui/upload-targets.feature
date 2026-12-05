@ui @training
Feature: The rider chooses which connected services receive finished rides
  Ride uploads are chosen in Settings, Data & connections, in the row "Finished rides" (ADR 0075 C.12,
  ADR 0116, ADR 0150): one switch per upload provider, all on by default until the rider switches
  one off. In the debriefing, Save
  uploads the ride's FIT file to every enabled and connected service at once and closes once all of
  them have it. When one service fails and another already succeeded, Try again retries only the
  service that has not received the ride yet.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-debriefing, ui-settings, planner-intervals-icu, ui-training-plan, ui-next-ride, ui-area-me" together with the simulated intervals.icu
    And a test device plugin "test-device"
    And the second upload target plugin is installed
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the secret store holds a token for intervals.icu
    And the local time is "2026-11-04 08:00"

  Scenario: Settings lists every upload service enabled by default, and also in German
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the row "Finished rides" offers "Fixture log, intervals.icu"
    And the row "Finished rides" has "Fixture log, intervals.icu" enabled
    When I open the tab "General"
    And I press "Deutsch"
    Then the row "Fertige Fahrten" offers "Fixture log, intervals.icu"

  Scenario: Save uploads to both enabled services and closes once both succeeded
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing shows "Save uploads the ride to Fixture log and intervals.icu."
    When I press "Save"
    Then intervals.icu received the ride's FIT file as an activity with the session as its external id
    And the second upload target received 1 upload
    And the "main" screen is shown

  Scenario: Switching off an upload target in Settings keeps it off across restarts and skips it on Save
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I switch "Fixture log" off in the row "Finished rides"
    Then the row "Finished rides" has "intervals.icu" enabled
    When ridrs restarted
    And I reload the UI
    And I press "Settings"
    Then the row "Finished rides" has "intervals.icu" enabled
    When I press Back
    And I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing shows "Save uploads the ride to intervals.icu as Alex Rider."
    When I press "Save"
    Then intervals.icu received 1 upload
    And the second upload target received 0 uploads
    And the "main" screen is shown

  Scenario: Partial failure retries only the target that failed without uploading twice to the other
    Given the second upload target cannot be reached
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    Then intervals.icu received 1 upload
    And the second upload target received 0 uploads
    And the debriefing shows "Fixture log could not be reached. The ride is kept on this device."
    And the debriefing offers "Try again", "Save without upload" and "Delete"
    When the second upload target can be reached again
    And I press "Try again"
    Then the second upload target received 1 upload
    And intervals.icu received 1 upload
    And the "main" screen is shown
