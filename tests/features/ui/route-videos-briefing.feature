@ui
Feature: The briefing says how many videos of a GPX route are on the device
  Before a ride on a route ridden by its GPX the briefing (ADR 0130) says how many of the route's
  videos are on the device (plans/routen-mit-videos.md, phase 3): a stretch whose video is missing
  is ridden on the road in 3D, so the rider may want to wait for a download first.

  The route is the invented Testpass of tests/fixtures/scenic with its one video
  "vg-col-de-pennes".

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local, ui-area-ride, ui-route-profile, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"

  Scenario: All videos of the route are on the device
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And I press "Go"
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "1 of 1 videos loaded"

  Scenario: A video that could not be downloaded is counted as missing
    Given the simulated downloads fail with "The server is busy"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And I press "Go"
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "0 of 1 videos loaded"
