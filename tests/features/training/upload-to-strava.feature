@training @ui
Feature: Finished rides go to Strava
  Save in the debriefing uploads the ride's FIT file to Strava (ADR 0116). Strava answers the
  upload at once and processes the file afterwards, so ridrs asks how the upload goes until the
  activity is there. A file Strava already has is a duplicate there: the ride is on Strava, so the
  upload counts as done. A file Strava cannot process stays on this device. The ride goes up as a
  virtual ride without Strava's trainer flag: with it Strava takes the ride for one without GPS and
  shows neither the route nor the elevation of the FIT file.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-debriefing, ui-settings, planner-strava, ui-strava" together with the simulated Strava
    And a test device plugin "test-device"
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the secret store holds valid Strava tokens
    And the local time is "2026-11-04 08:00"

  Scenario: Save uploads the ride and closes once Strava has processed it
    Given Strava processes an upload after 2 questions
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing offers "Save & upload"
    When I press "Save & upload"
    Then Strava received the ride's FIT file as a virtual ride without the trainer flag, with the session as its external id
    And Strava was asked 2 times how the upload goes
    And the "main" screen is shown

  Scenario: A ride Strava already has counts as uploaded
    Given Strava finds every upload a duplicate of an activity it has
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    Then Strava received 1 upload
    And the "main" screen is shown

  Scenario: A file Strava cannot process stays on this device
    Given Strava cannot process uploaded files
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    Then the debriefing shows "Strava did not accept the ride. The ride is kept on this device."
    And the debriefing offers "Try again", "Save without upload" and "Delete"

  @ride-save
  Scenario: Retry resumes polling after a lost processing reply
    Given Strava processes an upload after 2 questions
    And the first Strava upload status reply is lost
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    Then the debriefing shows "Strava could not be reached."
    When I press "Try again"
    Then the "main" screen is shown
    And Strava received 1 upload
    And Strava was asked 2 times how the upload goes

  @ride-save
  Scenario: Retry checks Strava activities if even the upload id was lost
    Given Strava stores the ride but loses the initial upload reply
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    Then the debriefing shows "Strava could not be reached."
    When I press "Try again"
    Then the "main" screen is shown
    And Strava received 1 upload
