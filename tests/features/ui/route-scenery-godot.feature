@ui
Feature: Godot draws the route's scenery under the page
  Riding a GPX route, the road, the terrain, the tunnels and the bridges between the videos are drawn
  by Godot under the transparent page (brief 22, ADR 0166), as the native video layer shows the
  videos (ADR 0158). The route world starts Godot's route scene with the route's files, `route.gpx`
  and, where the route has one, `terrain.pmtiles` (ADR 0163) and, on the terrain, `world.pmtiles`
  (ADR 0168): Godot reads them and builds the scene itself. With every physics batch the route world sends the rider's distance over the display's
  time as far as it is known, and where on the page its area lies, so Godot draws with its own
  frames. These are app calls (`world.godot-view.*`), not ride inputs: a replay knows nothing of
  them, and the route world stays the ride's sensor (ADR 0044). There is no other 3D renderer:
  without Godot the route world shows its videos and, between them, says that the road needs Godot.
  The native app runs Godot on the Mac; here a stand-in records what it was asked.

  The route is the invented Testpass of tests/fixtures/scenic: from 46.5° N, 10° E at 1000 m it
  climbs 150 m over 2 km due north at 7.5 %, then 1 km flat.

  Background:
    Given the ridrs plugins "activity-session, world-driver-ui, spatial-terrain, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-area-ride, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, data-archive-node, storage-media-node" together with the simulated downloads
    And a probe plugin "test-physics" that reads the spatial series "spatial.terrain" as well
    And ridrs Scenic also lists the GPX route "track-1"

  Scenario: Go starts Godot's route scene with the route's GPX
    Given a stand-in draws with Godot
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And Godot was started once with the scene "route" and the GPX of the route "video-source-scenic/track-1"
    And Godot was given no terrain
    And the route world says that the road is loading

  Scenario: Godot reads the route's terrain where the route has one
    Given a stand-in draws with Godot
    And ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And Godot was started once with the scene "route" and the GPX of the route "video-source-scenic/track-1"
    And Godot was given the terrain of the route "video-source-scenic/track-1"

  Scenario: Godot reads the route's world where the route has one beside its terrain
    Given a stand-in draws with Godot
    And ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And the downloaded route's folder holds the world file of tests/fixtures/terrain
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And Godot was given the terrain of the route "video-source-scenic/track-1"
    And Godot was given the world beside the GPX of the route "video-source-scenic/track-1"

  Scenario: Once Godot shows the road, the page is transparent over it
    Given a stand-in draws with Godot
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When Godot shows its picture
    Then eventually the route world leaves the road to Godot
    And the route world no longer says that the road is loading

  Scenario: Godot follows the ride
    Given a stand-in draws with Godot
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And Godot shows its picture
    When "test-physics" reports the odometer at 1000 m in a "physics.state-batch"
    Then eventually Godot's latest timetable ends at 1000 m of the route
    And Godot's latest timetable places it on the route world's area

  Scenario: The ride's end stops Godot
    Given a stand-in draws with Godot
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And Godot shows its picture
    When the rider finishes the ride
    Then Godot was stopped once

  Scenario: Without Godot the route world says that the road needs it, and still rides the GPX
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    When I press "Go"
    Then eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    And the route world says that the 3D road needs Godot
    When "test-physics" reports the odometer at 1000 m in a "physics.state-batch"
    Then eventually "world-driver-ui" accepted the input "world.terrain-preview" from 1000 m

  Scenario: When Godot fails, the route world says why
    Given a stand-in draws with Godot
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When Godot fails with "Godot stopped (exit status: 1)"
    Then eventually the route world says that the 3D road failed: "Godot stopped (exit status: 1)"
