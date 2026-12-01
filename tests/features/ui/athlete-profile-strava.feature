@training @ui
Feature: Strava as a source of the athlete profile, zones, and weight updates
  Strava offers the athlete profile (name, FTP, weight, heart rate zones in bpm, and power zones
  converted from watts to % FTP), while Planned workouts and the Workout library do not list Strava
  (ADR 0116). Because Strava's PUT /api/v3/athlete updates only weight, the Me area enables the
  weight stepper with draft Save/Discard while keeping FTP, maximum heart rate and zones read-only.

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
    When I press "Edit power zones"
    And I press "Edit heart rate zones"
    Then the Strava power zones in Me have upper bounds "55, 75, 90, 105, 120" % FTP and an open last zone
    And the Strava heart rate zones in Me have upper bounds "120, 145, 162, 178" bpm and an open last zone

  Scenario: Changing weight in Me saves to Strava while FTP and zones stay read-only
    Given the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    And I press "Edit profile"
    And I press "Edit power zones"
    Then the button "Raise FTP" is disabled
    And the button "Raise Max HR" is disabled
    And the button "Add Power zone" is disabled
    And the button "Raise Weight" is enabled
    And the page says "Only weight can be changed on Strava."
    When I press "Raise Weight"
    And I press "Save"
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
    And I press "Edit profile"
    Then the FTP reads "250 W"
    And the weight reads "72.0 kg"
    And the button "Raise Weight" is disabled
    And the page says "Strava cannot be changed here."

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
