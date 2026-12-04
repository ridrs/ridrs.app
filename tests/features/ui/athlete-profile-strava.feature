@training @ui
Feature: Strava as a source of the athlete profile, zones, and weight updates
  Strava offers the athlete profile (name, FTP, weight, heart rate zones in bpm, and power zones
  converted from watts to % FTP), while Planned workouts and the Workout library do not list Strava
  (ADR 0116). Because Strava's PUT /api/v3/athlete updates only weight, the performance editor
  enables only the weight stepper (ADR 0142), while FTP, LTHR, maximum heart rate and zones stay
  read-only.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, ui-area-training, library-ridrs, profile-local, planner-strava, ui-strava" together with the simulated Strava
    And a test device plugin "test-device"
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"

  Scenario: Strava offers the athlete profile and zones, but neither planned workouts nor a workout library
    Given the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the row "Athlete profile" offers "ridrs (this device), Strava"
    And the row "Athlete profile" has "Strava" chosen
    And the row "Planned workouts" offers "ridrs (this device)"
    And the row "Workout library" lists "ridrs (this device)"
    And the latest athlete handed to the next ride is from "strava" with an FTP of 250 W and a weight of 72 kg
    When I press Back
    And I press "Profile"
    Then the FTP reads "250 W"
    And the weight reads "72.0 kg"
    And the power zones end at "137, 187, 225, 262, 300"
    And the heart rate zones end at "120, 145, 162, 178"

  Scenario: Changing weight in Me saves to Strava while FTP and zones stay read-only
    Given the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the page says "Only weight can be changed on Strava."
    When I press "Edit power zones"
    Then the button "Add Power zone" is disabled
    And the zone model list is disabled
    When I press "Cancel"
    And I press "Edit performance"
    Then the button "Raise FTP" is disabled
    And the button "Raise Max HR" is disabled
    And the button "Raise LTHR" is disabled
    And the button "Raise Weight" is enabled
    And the page says "Only weight can be changed on Strava."
    When I press "Raise Weight"
    And I press "Save changes"
    Then Strava received "PUT /api/v3/athlete" with a weight of 72.5 kg
    And the weight reads "72.5 kg"
    And the latest athlete handed to the next ride is from "strava" with an FTP of 250 W and a weight of 72.5 kg

  Scenario: Without the profile:write scope, Strava's whole profile is read-only
    Given the athlete granted Strava only the scopes "read,profile:read_all,activity:read_all,activity:write"
    And the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the FTP reads "250 W"
    And the weight reads "72.0 kg"
    And the page says "Strava cannot be changed here."
    When I press "Edit performance"
    Then the button "Raise Weight" is disabled

  Scenario: Offline, the cached Strava profile stands in
    Given the secret store holds valid Strava tokens
    And the host has started
    And the athlete profile of "strava" is in use
    And the local time is "2026-11-04 09:30"
    And the Strava host is restarted while Strava is unreachable
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the row "Athlete profile" has "Strava" chosen
    And the row "Athlete profile" shows a status starting with "Offline · last loaded"
