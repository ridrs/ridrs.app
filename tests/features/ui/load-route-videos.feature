@ui
Feature: The missing videos of a downloaded GPX route can be loaded
  A route ridden by its GPX downloads its videos with it (ADR 0155). A video whose download failed
  is missing, and so is every video of a route downloaded before its videos came with it: their
  stretches are ridden on the road in 3D. The route's details and the briefing say how many of
  the route's videos are on the device, and while some are missing and none of them is loading,
  they offer "Load videos" (ADR 0159). It starts the download of each missing video, each a job of
  its own. Nothing downloads unasked.

  The route is the invented Testpass of tests/fixtures/scenic with its one video
  "vg-col-de-pennes".

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local, ui-area-ride, ui-route-profile, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And the simulated downloads fail with "The server is busy"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    Then the route offer "video-source-scenic/vg-col-de-pennes" is "failed"

  Scenario: The route's details load its missing videos
    Then the route details read "0 of 1 videos loaded"
    When the simulated downloads work again
    And I press "Load videos"
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And the route details read "1 of 1 videos loaded"
    And the page offers no "Load videos" button

  Scenario: The briefing loads the missing videos with the arrows and Enter
    When I press "Go"
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "0 of 1 videos loaded"
    And the focus is on "Start Ride"
    When the simulated downloads work again
    And I move the focus to "Load videos"
    And I press Enter
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And the briefing's route reads "1 of 1 videos loaded"
    And the page offers no "Load videos" button
    And the focus is on "Change route"
