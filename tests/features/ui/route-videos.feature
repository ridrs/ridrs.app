@ui
Feature: The videos of a GPX route play at their stretches
  A route ridden by its GPX has videos along stretches of it (plans/routen-mit-videos.md, phase 3).
  Downloading the route downloads its videos too, each a download of its own, a background job
  (ADR 0114), and each a video route of its own that other routes can share. The route world plays
  a downloaded video where it covers the route and draws the road in 3D between the videos and
  where a video is not on the device. Where the video plays, its picture follows the route's
  distance: the video's GPX projected onto the route says which second of the video shows which
  metre of the route. The distance itself always comes from the route's GPX.

  The route is the invented Testpass of tests/fixtures/scenic: 3 km due north, its video
  "vg-col-de-pennes" runs from 1000 m to 2500 m of it, from second 30 to second 330 of the video.
  The simulated package of that video is filmed along the Testpass from 850 m on at 5 m/s, so
  second 30 is at 1000 m and second 180 at 1750 m. The scenarios have no video decoder and no
  WebGL: they check what the route world would show.

  Background:
    Given the ridrs plugins "activity-session, world-driver-ui, spatial-terrain, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-area-ride, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And the simulated downloads serve packages filmed along the Testpass
    And a probe plugin "test-physics" that reads the spatial series "spatial.terrain" as well
    And ridrs Scenic also lists the GPX route "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: Downloading a GPX route downloads its videos as jobs of their own
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    Then the route details offer a "Go" button
    And there is a finished download job "Col de Pennes - Climb it twice!"
    And the media storage holds the route "video-source-scenic/vg-col-de-pennes" titled "Test route"

  Scenario: The video plays at its stretch and the road between
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And the route world reads "Video in 1.0 km"
    When "test-physics" reports the odometer at 1750 m in a "physics.state-batch"
    Then eventually the route world shows the video "video-source-scenic/vg-col-de-pennes" at 180 s
    And "test-physics" reads at 1755 m a gradient of about 7.5 %
    When "test-physics" reports the odometer at 2700 m in a "physics.state-batch"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 2700 m

  Scenario: A video that is not on the device leaves its stretch to the road
    Given the simulated downloads fail with "The server is busy"
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And the route world does not read "Video in"
    When "test-physics" reports the odometer at 1750 m in a "physics.state-batch"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 1750 m
