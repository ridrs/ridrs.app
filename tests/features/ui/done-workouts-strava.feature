@ui @training
Feature: A ride that intervals.icu and Strava both have is listed once
  Every provider of `training.history` adds to the rides done (ADR 0076). A ride recorded by
  another device reaches intervals.icu and Strava with external ids of their own, which differ: two
  rides of the same sport that start within 5 minutes of each other are one ride, listed once, with
  what the richer of the two has (ADR 0116). Strava cannot delete an activity, so the ride is not
  dragged into the bin: it would stay on Strava.

  Here intervals.icu, Strava, the browser and the secret store are simulated. It is Wednesday 4
  November 2026.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-tile-ride-start, ui-settings, ui-area-training, ui-area-me, profile-local, planner-intervals-icu, planner-strava, ui-training-plan, ui-recycle-bin, ui-next-ride" together with the simulated intervals.icu and Strava
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"

  Scenario: Rides of the same sport within 5 minutes are one ride though their external ids differ
    Given intervals.icu has done:
      | date       | start | type | name       | duration | load | external id |
      | 2026-11-02 | 07:30 | Ride | Sweet Spot | 1h       | 75   | garmin-4711 |
    And Strava has done:
      | date       | start | type | name          | duration | external id         |
      | 2026-11-02 | 07:33 | Ride | Morning Ride  | 1h       | garmin_push_4711    |
      | 2026-11-02 | 17:00 | Ride | Evening Ride  | 1h       |                     |
    And the secret store holds a token for intervals.icu
    And the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the calendar day "Monday" shows "Evening Ride" as done
    And the calendar day "Monday" shows "Sweet Spot" as done
    And the calendar day "Monday" shows 2 done rides
    And the ride "Sweet Spot" cannot be dragged
    And the ride "Evening Ride" cannot be dragged
