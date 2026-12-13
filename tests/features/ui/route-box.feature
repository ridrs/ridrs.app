@ui
Feature: A box at the top right shows the route being ridden
  `ui-hud-gauges` adds a HUD element at the top right for the route of the ride: first its map,
  tilted a little as if seen from above and behind, with the track, where the rider is, and the
  route's single-line title alone (no label) on a soft scrim along the map's top edge; the map goes
  on downwards without a dividing line and is the background of the elevation profile below it, with the part ridden, where the rider is along it (a line from the foot of the
  profile up to the elevation line, not above it), and the remaining distance, large, beside the
  total distance, placed in the corner of the profile (top or bottom, left or right) where it
  collides least with the drawn elevation. Below the elevation line a strip stays free, so the
  map's attribution reads under it; the ground's colour bands go on into it, fading out. The map is a real map where the page can
  draw one (ADR 0097): OpenFreeMap's tiles, leaning back, the camera following the rider. Where it
  cannot (no WebGL, as in these headless scenarios, or offline), the map is the GPX track of the
  route's ride package (ADR 0094), or the line of a GPX route (ADR 0153), alone, on a plane leaning back. The profile draws the route
  offer's elevations. A ride without a route hides the route box.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-activity-screen, ui-hud-gauges" together with a test device plugin "test-device"
    And the route box fixture route is installed
    And the host has started
    And the ridrs UI is shown

  Scenario: The route box sits at the top right and shows the map with its single-line title, then the profile with distance
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    Then the route box sits at the top right
    And the route box shows, in this order, "map, profile"
    And the route map shows the single-line title "Hill" at its top
    And the route map shows the title without a label
    And the route profile shows the distance "1.2 / 1.2 km"
    And the route profile shows the remaining distance "1.2" larger than the total distance

  Scenario: The map goes on behind the profile, without a dividing line
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    Then the route map continues behind the route profile
    And the route profile has no dividing line to the map

  Scenario: Without a map renderer the map draws the whole track alone, tilted
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    Then the route map is the track alone
    And the route map draws a track of 5 points
    And the route map is tilted

  Scenario: On a GPX route the map draws the route's line
    A GPX route (ADR 0153) has no control file: its line is the route's `route.gpx`.
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "gpx"
    Then the route map is the track alone
    And the route map draws a track of 5 points
    And the route map shows the single-line title "Scenic" at its top

  Scenario: The map marks the rider and the part ridden
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the world reports the rider at 46.0040, 7.0000 after 450 m
    Then the route map marks the rider
    And the route map shows 3 points of the track as ridden

  Scenario: On an out-and-back route the ridden part follows the distance ridden, not the return leg
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "out-and-back"
    When the world reports the rider at 46.00201, 7.0000 after 223 m
    Then the route map shows 2 points of the track as ridden
    When the world reports the rider at 46.00201, 7.0000 after 667 m
    Then the route map shows 4 points of the track as ridden

  Scenario: After a cut of the video the map and the profile follow the rider, not the odometer
    The odometer counts only what the rider rides; a cut of the video skips the road between its
    two sides, which the route's track still runs along. Where the world puts the rider tells how
    far along the track that is.
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "cut"
    When the world reports the rider at 46.0220, 7.0000 after 667 m
    And the physics reports a road gradient of 2.0 % after 667 m
    Then the route map shows 5 points of the track as ridden
    And the route profile marks the rider at about 92 % of the route

  Scenario: The profile marks the rider along the route and updates the remaining distance
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the physics reports a road gradient of 4.5 % after 300 m
    Then the route profile marks the rider at 25 % of the route
    And the route profile shows the distance "0.9 / 1.2 km"

  Scenario: A click in the profile teleports the ride there
    A click asks for the distance under the pointer (`activity.teleport-requested`, ADR 0164); the
    physics moves the ride.
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the rider clicks the route profile at 25 % of its width
    Then the route box asked to teleport the ride to 300 m

  Scenario: After a cut of the video a click teleports the odometer, not the track
    The profile is drawn along the track; the physics counts the odometer, which skips the cut:
    the end of the 2669 m track is 890 m on the odometer.
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "cut"
    And the world reports the rider at 46.0220, 7.0000 after 667 m
    And the physics reports a road gradient of 2.0 % after 667 m
    And the route profile marks the rider at about 92 % of the route
    When the rider clicks the route profile at 100 % of its width
    Then the route box asked to teleport the ride to 890 m

  Scenario: The profile leaves a strip below the elevation line for the map's attribution
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    Then the route profile keeps its elevation line at least 14 px above its foot
    And the route profile's ground reaches at least 8 px below the lowest point of its elevation line

  Scenario: The line marking the rider goes from the foot of the profile up to the elevation line only
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the physics reports a road gradient of 4.5 % after 600 m
    Then the route profile's rider line ends at the elevation line
    And the route profile's rider line starts at the foot of the elevation drawing

  Scenario: On a climb the distance sits at the top left, where the profile is low
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    Then the route profile places its distance at the "top-left"

  Scenario: On a flat route the distance sits at the top right
    When "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "flat"
    Then the route profile places its distance at the "top-right"

  Scenario: A ride without a route hides the route box
    When I start a free ride
    Then the route box is not shown

  Scenario: The map and profile advance between world fixes
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    And the world reports the rider at 46.0000, 7.0000 after 0 m
    And the route map marks the rider
    When "test-device" reports the odometer at 3.0 m in a "physics.state-batch"
    Then the route map marks the rider 3 m along the first stretch
    And the highlighted profile reaches the rider at 3 m of 1200 m

  Scenario: The last few metres remain readable
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the physics reports a road gradient of 2.0 % after 1162 m
    Then the route profile shows the distance "38 m / 1.2 km"
