@ui
Feature: The videos of a route can be streamed instead of downloaded
  A video whose downloader can stream it (ADR 0178) need not be downloaded before the ride: its
  bytes come from the internet into a cache on the device, minutes ahead of the rider. Where a
  route's videos can be streamed, its details and the briefing offer "Stream" beside "Download",
  and "Stream videos" beside "Load videos". The route's own files are downloaded; its videos are
  streamed, count as loaded, and the route says that they need the internet while riding.

  The route is the invented Testpass of tests/fixtures/scenic with its one video
  "vg-col-de-pennes", whose downloader here streams it but cannot download it.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local, ui-area-ride, ui-route-profile, ui-world-route, video-source-scenic, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And a test downloader streams ride packages but cannot download them
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"

  Scenario: The route's details stream its videos
    Then the route offer "video-source-scenic/track-1" can be streamed
    And the route details offer a "Stream" button
    When I press "Stream"
    Then the test downloader was asked to stream the route "video-source-scenic/vg-col-de-pennes"
    And eventually the route offer "video-source-scenic/track-1" is on the device
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And the route details read "1 of 1 videos loaded"
    And the route details read "Streamed videos need the internet while riding"

  Scenario: The route's details stream the videos a download left missing
    When I press "Download"
    Then the route offer "video-source-scenic/vg-col-de-pennes" is "failed"
    And the route details offer a "Stream videos" button
    When I press "Stream videos"
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And the route details read "1 of 1 videos loaded"
    And the page offers no "Stream videos" button

  Scenario: The briefing streams the missing videos with the arrows and Enter
    When I press "Download"
    Then the route offer "video-source-scenic/vg-col-de-pennes" is "failed"
    When I press "Go"
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    And I move the focus to "Stream videos"
    And I press Enter
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And the briefing's route reads "1 of 1 videos loaded"
    And the briefing's route reads "Needs the internet"
    And the focus is on "Change route"
