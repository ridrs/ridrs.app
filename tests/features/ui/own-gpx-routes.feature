@ui
Feature: A rider's own GPX is a route ridden in the route world
  A rider brings a route as a GPX file of their own (plans/routen-mit-videos.md, D6): dragged onto
  the window (ADR 0093) or chosen with "Import GPX route" in the section Scenic of the ride page.
  `route-source-local` keeps it as the route's `route.gpx` and offers it as a route of the kind
  `route`, ridden by its GPX in the route world, as a GPX route of ridrs Scenic is.

  Here the drag is simulated (`data.drop`); recognising, previewing and importing are the real
  plugins on a media folder of the scenario. The GPX is the invented Testpass: 3 km due north,
  150 m up.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-route-profile, ui-area-ride, ui-world-route, ui-activity-screen, video-source-local, route-source-local, data-archive-node, storage-media-node, file-drop, ui-file-drop" together with the simulated drop
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: A GPX over the window shows its route's tile
    When the rider drags the GPX "Testpass.gpx" of the Testpass onto the window
    Then the drop layer shows the tile "Testpass"
    And the tile "Testpass" reads "3.0 km"
    And the tile "Testpass" reads "GPX route"
    And the drop layer says "Let go to add 1 GPX route to your routes"

  Scenario: Letting go of a GPX imports it, and it is ridden in the route world
    Given the rider drags the GPX "Testpass.gpx" of the Testpass onto the window
    When the rider lets go of it
    Then the route offer "route-source-local/testpass" is "ready"
    When I press "Ride"
    Then the section "Scenic" lists "Testpass"
    When I press "Testpass"
    And I press "Go"
    Then the ride was requested in the world "ui-world-route/landscape" on the route "route-source-local/testpass"
    And eventually the route world shows the road of "Testpass", 3000 m long, at 0 m

  Scenario: A GPX without a track is not taken
    When the rider drags the GPX "Leer.gpx" without a track onto the window
    And the dragged files are read
    Then the drop layer is not shown

  Scenario: The section Scenic offers to import a GPX route
    When I press "Ride"
    Then the section "Scenic" lists "Import GPX route"
    And the section "Scenic" lists "Import video"
