@ui
Feature: G opens the road in 3D in a window of its own
  Riding a GPX route, the key G opens a second window of the app beside the video: the road in
  3D at the rider's distance, drawn by Godot under the window's page as in the route world where
  no video is (ADR 0162, ADR 0166). G again, or the ride's end, closes it. The route world gives
  the window the route's GPX, terrain and world files once (ADR 0168), which Godot reads, and, with every physics
  batch, the distance over the display's time as far as it is known, so the window draws with its
  own frames, as the native video layer does (ADR 0144). The
  window is an app call (`world.road-window.*`), not a ride input: a replay knows nothing of it.
  The native app opens it on the desktop; here a stand-in records what it was asked.

  The route is the invented Testpass of tests/fixtures/scenic: from 46.5° N, 10° E at 1000 m it
  climbs 150 m over 2 km due north at 7.5 %, then 1 km flat.

  Background:
    Given the ridrs plugins "activity-session, world-driver-ui, spatial-terrain, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-area-ride, ui-world-route, video-source-scenic, download-ride-package, download-route-gpx, data-archive-node, storage-media-node" together with the simulated downloads
    And a probe plugin "test-physics" that reads the spatial series "spatial.terrain" as well
    And ridrs Scenic also lists the GPX route "track-1"

  Scenario: G opens the road window with the route's line, G again closes it
    Given a stand-in opens the road window
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g"
    Then the road window was opened once, with the route "Testpass" and the GPX of the route "video-source-scenic/track-1"
    And the road window was given no terrain
    And the road window is open
    When I press the key "g"
    Then the road window was closed once
    And the road window is closed

  Scenario: The road window draws the route's terrain where the route has one
    Given a stand-in opens the road window
    And ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g"
    Then the road window was opened once, with the route "Testpass" and the GPX of the route "video-source-scenic/track-1"
    And the road window was given the terrain of the route "video-source-scenic/track-1"
    And the road window was given no world

  Scenario: The road window draws the route's world where the route has one beside its terrain
    Given a stand-in opens the road window
    And ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And the downloaded route's folder holds the world file of tests/fixtures/terrain
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g"
    Then the road window was opened once, with the route "Testpass" and the GPX of the route "video-source-scenic/track-1"
    And the road window was given the terrain of the route "video-source-scenic/track-1"
    And the road window was given the world beside the GPX of the route "video-source-scenic/track-1"

  Scenario: The road window follows the ride
    Given a stand-in opens the road window
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g"
    And "test-physics" reports the odometer at 1000 m in a "physics.state-batch"
    And "test-physics" reports the odometer at 1001 m in a "physics.state-batch"
    Then the road window's latest timetable ends at 1001 m of the route

  Scenario: The ride's end closes the road window
    Given a stand-in opens the road window
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g"
    And the rider finishes the ride
    Then the road window was closed once

  Scenario: Where the app has no road window, G changes nothing
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g"
    Then the route world still shows the road of "Testpass", 3000 m long, at 0 m

  Scenario: G with a modifier is not the road window's
    Given a stand-in opens the road window
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Ride"
    And I press "Testpass"
    And I press "Download"
    And the route details offer a "Go" button
    And I press "Go"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m
    When I press the key "g" with Command
    Then the road window was never opened
