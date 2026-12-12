@ui
Feature: Videos published only for routes are listed nowhere on their own
  ridrs Scenic can publish a video only for routes (ADR 0176): it plays along a GPX route that it
  is assigned to, but it is no video of its own. The ride page and the briefing's choice of route
  leave it out; the route it belongs to counts it among its videos as before.

  The route is the invented Testpass of tests/fixtures/scenic with its one video
  "vg-col-de-pennes" (titled "Col de Pennes - Climb it twice!").

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local, ui-area-ride, ui-route-profile, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And ridrs Scenic publishes "vg-col-de-pennes" only for routes
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The ride page has no card for it, its route still counts it
    When I press "Ride"
    Then the section "Scenic" lists "Testpass"
    And the section "Scenic" lists "Rousset - 1 - Col de Pennes, Aucelon, Roanne"
    And the section "Scenic" does not list "Col de Pennes - Climb it twice!"
    And the route "Testpass" reads "1 video · 50 % with video"

  Scenario: It stays off the ride page once it came with its route
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And I press Back
    Then the section "Scenic" lists "Testpass"
    And the section "Scenic" does not list "Col de Pennes - Climb it twice!"

  Scenario: The briefing's choice of route leaves it out
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "1 of 1 videos loaded"
    When I press "Change route"
    And I press "All"
    And I search the selection for "Col de Pennes"
    Then the selection offers "Rousset - 1 - Col de Pennes, Aucelon, Roanne"
