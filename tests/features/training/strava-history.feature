@ui @training
Feature: The Training calendar lists the rides of Strava
  A connected Strava account adds its cycling activities to the rides done of the Training area
  (ADR 0116): the data type `training.history` under the key `strava`. A start reads the last two
  weeks, 100 activities a request; the large calendar asks for the weeks of the month it shows
  (`training.range.load`, at most 42 days). What was read stays valid for 15 minutes. Strava's
  Relative Effort is not a training load, so the rides have none. Strava has no endpoint to delete
  an activity: a ride Strava has is not dragged into the bin, and a ride of ridrs uploaded to Strava
  is listed once, while two rides of ridrs stay two however close in time they are.

  Here Strava, the browser and the secret store are simulated. It is Wednesday 4 November 2026.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, history-ridrs, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-tile-ride-start, ui-activity-screen, ui-debriefing, ui-settings, ui-area-training, ui-area-me, profile-local, planner-strava, ui-strava, ui-training-plan, ui-recycle-bin, ui-next-ride" together with the simulated Strava
    And a test device plugin "test-device"
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"

  Scenario: The cycling activities of Strava are listed on their days, without a training load
    Given Strava has done:
      | date       | start | type       | name        | duration |
      | 2026-11-02 | 07:30 | Ride       | Sweet Spot  | 1h       |
      | 2026-11-03 | 06:30 | GravelRide | Gravel Loop | 2h       |
      | 2026-11-03 | 18:00 | Run        | Evening Run | 30m      |
    And the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the calendar day "Monday" shows "Sweet Spot" as done
    And the calendar day "Tuesday" shows "Gravel Loop" as done
    And the calendar day "Tuesday" shows 1 done ride
    And the rides of Strava are read only and have no training load
    And Strava was asked for the activities 100 at a time

  Scenario: A start within 15 minutes of the last read asks Strava for no rides
    Given Strava has done:
      | date       | start | type | name       | duration |
      | 2026-11-02 | 07:30 | Ride | Sweet Spot | 1h       |
    And the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the calendar day "Monday" shows "Sweet Spot" as done
    When the simulated Strava forgets the requests so far
    And ridrs restarted
    And I reload the UI
    And I press "Training"
    Then the calendar day "Monday" shows "Sweet Spot" as done
    And Strava received 0 requests "GET /api/v3/athlete/activities"

  Scenario: The large calendar reads the rides of an earlier month
    Given Strava has done:
      | date       | start | type        | name         | duration |
      | 2026-10-13 | 07:00 | VirtualRide | Morning Ride | 45m      |
    And the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I press "Open large calendar"
    And I press "Previous month"
    Then the calendar date "2026-10-13" shows "Morning Ride" as done

  Scenario: A ride Strava has cannot be dragged into the bin
    Given Strava has done:
      | date       | start | type | name       | duration |
      | 2026-11-02 | 07:30 | Ride | Sweet Spot | 1h       |
    And the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the calendar day "Monday" shows "Sweet Spot" as done
    And the ride "Sweet Spot" cannot be dragged

  Scenario: Two rides of ridrs uploaded to Strava minutes apart stay two rides, each listed once
    Given the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Start ride"
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    Then the "main" screen is shown
    When I press "Start ride"
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    Then the "main" screen is shown
    And Strava received 2 uploads
    When Strava has the uploaded rides as activities
    And the local time is "2026-11-04 08:30"
    And ridrs restarted
    And I reload the UI
    And I press "Training"
    Then the rides of Strava hold 2 rides
    And the calendar day "Wednesday" shows 2 done rides
