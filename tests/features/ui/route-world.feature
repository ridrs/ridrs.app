@ui
Feature: A GPX route is ridden in the route world
  A route of the kind `route` is ridden by its GPX (plans/routen-mit-videos.md, phase 2): Go starts
  the ride in the world `ui-world-route/landscape`, which reads the `route.gpx` of the downloaded
  route and is the ride's sensor like every world (ADR 0044): it tells the host the gradient ahead
  (`ui.terrain-observed`) and the rider's place on the route (`ui.position-observed`), so trainer,
  recording and FIT follow the GPX. It draws the route as a simple road in 3D (`@ridrs/road-view`);
  the scenarios have no WebGL and check what it would draw.

  The route is the invented Testpass of tests/fixtures/scenic: from 46.5° N, 10° E at 1000 m it
  climbs 150 m over 2 km due north at 7.5 %, then 1 km flat. A probe stands in for the physics'
  odometer.

  Background:
    Given the ridrs plugins "activity-session, world-driver-ui, spatial-terrain, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-area-ride, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, data-archive-node, storage-media-node" together with the simulated downloads
    And a probe plugin "test-physics" that reads the spatial series "spatial.terrain" as well
    And ridrs Scenic also lists the GPX route "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button

  Scenario: Go rides a downloaded GPX route in the route world
    When I press "Go"
    Then the "activity" screen is shown
    And the ride was requested in the world "ui-world-route/landscape" on the route "video-source-scenic/track-1"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m

  Scenario: The route world opens after an earlier ride's physics reported
    # The bridge hands a new subscriber the latest physics batch at once, while the world mounts.
    Given "test-physics" reported the odometer at 500 m in an earlier ride
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m

  Scenario: The gradient of the ride is the GPX's
    When I press "Go"
    # A world that loads its route only after the ride moved takes it for a switch mid-ride
    # (ADR 0108) and starts the route there: the probe moves once the road is shown.
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And "test-physics" reports the odometer at 1000 m in a "physics.state-batch"
    Then eventually "world-driver-ui" accepted the input "world.terrain-preview" from 1000 m
    And "test-physics" reads at 1005 m a gradient of about 7.5 %
    When "test-physics" reports the odometer at 2500 m in a "physics.state-batch"
    Then eventually "world-driver-ui" accepted the input "world.terrain-preview" from 2500 m
    And "test-physics" reads at 2505 m a gradient of 0 % on "asphalt" ("sampled")
    And eventually the route world shows the road of "Testpass", 3000 m long, at 2500 m

  Scenario: The rider's place is on the GPX
    When I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And "test-physics" reports the odometer at 1000 m in a "physics.state-batch"
    # 1000 m due north of 46.5° N is 0.0089932° of latitude; 1000 m of 7.5 % climb 75 m.
    Then eventually "world-driver-ui" accepted the position at 1000 m on 46.5089932° N, 10° E, 1075 m above sea level

  Scenario: The road runs through the route's terrain, its sources credited
    # The terrain of tests/fixtures/terrain lies around the same start (ADR 0163).
    Given the downloaded route's folder holds the terrain file of tests/fixtures/terrain
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And eventually the route world credits the terrain to "Copernicus test" and "DTM test, CC BY 4.0"

  Scenario: The route's world is credited beside its terrain
    # The world of tests/fixtures/terrain lies along the same start (ADR 0168).
    Given the downloaded route's folder holds the terrain file of tests/fixtures/terrain
    And the downloaded route's folder holds the world file of tests/fixtures/terrain
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And eventually the route world credits the world to "© OpenStreetMap contributors" and "DSM test, CC BY 4.0"

  Scenario: A route without a terrain file runs on the plain and credits no terrain
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And the route world credits no terrain
    And the route world credits no world
