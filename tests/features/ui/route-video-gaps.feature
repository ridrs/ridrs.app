@ui
Feature: A video that jumps leaves the jump to the road
  A video along a stretch of a GPX route may jump: a cut forward, or a while where the camera is
  off the route. The ride never jumps with it (plans/routen-mit-videos.md, phase 4, ADR 0157):
  where the route's distance between two points of the video's track jumps by more than 80 m, the
  video ends, the road in 3D carries the ride across, and the video goes on beyond the jump. Each
  piece is smoothed on its own and read ahead on its own. Before the road comes, the world says
  that the video ends.

  The route is the invented Testpass of tests/fixtures/scenic: 3 km due north, its video
  "vg-col-de-pennes" runs from 1000 m to 2500 m of it, from second 30 to second 330 of the video.
  The simulated package of that video is filmed from 850 m on at 5 m/s, but at second 150, at
  1600 m, it cuts 300 m forward: second 151 is at 1905 m, second 170 at 2000 m.

  Background:
    Given the ridrs plugins "activity-session, world-driver-ui, spatial-terrain, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-area-ride, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And the simulated downloads serve packages filmed along the Testpass with a cut at 1600 m
    And a probe plugin "test-physics" that reads the spatial series "spatial.terrain" as well
    And ridrs Scenic also lists the GPX route "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    And I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m

  Scenario: The road carries the ride across the cut, and the video goes on beyond it
    When "test-physics" reports the odometer at 1300 m in a "physics.state-batch"
    Then eventually the route world shows the video "video-source-scenic/vg-col-de-pennes" at 90 s
    When "test-physics" reports the odometer at 1750 m in a "physics.state-batch"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 1750 m
    And the route world reads "Video in 0.2 km"
    And "test-physics" reads at 1755 m a gradient of about 7.5 %
    When "test-physics" reports the odometer at 2000 m in a "physics.state-batch"
    Then eventually the route world shows the video "video-source-scenic/vg-col-de-pennes" at 170 s

  Scenario: The world says that the video ends before the road comes
    When "test-physics" reports the odometer at 1300 m in a "physics.state-batch"
    Then eventually the route world shows the video "video-source-scenic/vg-col-de-pennes" at 90 s
    And the route world does not read "Video ends"
    When "test-physics" reports the odometer at 1500 m in a "physics.state-batch"
    Then the route world reads "Video ends"
