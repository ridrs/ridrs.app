@ui
Feature: The briefing readies the videos of the chosen route
  A video downloaded from YouTube is a fragmented MP4 that the video world opens by its fragment
  index (ADR 0161). Read for the first time, the index takes some seconds: the briefing reads it
  for every video of the chosen route that is on the device, while the rider chooses the workout,
  so that the ride starts with its video and not with the road.

  The route is the invented Testpass of tests/fixtures/scenic with its one video
  "vg-col-de-pennes", here the 20 s test pattern in 20 fragments.

  Scenario: Choosing a route reads the fragment index of its videos
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local, ui-area-ride, ui-route-profile, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And the simulated downloads serve packages with a fragmented video
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And no fragment index is kept yet
    When I press "Go"
    Then the "briefing" screen is shown
    And eventually a fragment index of 20 fragments is kept
