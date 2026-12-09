Feature: Tunnels and bridges along a GPX route
  Where a route has a terrain file (ADR 0163), its tunnels and bridges (from OSM, by video2gpx
  route-elevation) are in it, in m of the route as ridrs measures it. The terrain is not burned
  over a tunnel, so the mountain stays, nor under a bridge, so the valley stays. The road view
  draws a tunnel as a tube with a floor, a kerb along either wall and a portal at either mouth, the cut in front of it running into the
  tunnel so the mouth lies in the open, and a bridge with a deck, railings and piers. Without a
  terrain file the road knows of neither, as before.

  The test route (tests/fixtures/terrain): 2 km due north from 46.5° N, 10° E, climbing 5 % from
  1000 m in a valley, a tunnel from 0.9 to 1.1 km and a bridge from 1.5 to 1.6 km.

  Background:
    Given the test route with its terrain file

  Scenario: The tunnels and bridges lie where the GPX has them
    Then the road knows a tunnel from 900 m to 1100 m and a bridge from 1500 m to 1600 m, to 2 m
    But a route without a terrain file knows no tunnel and no bridge

  Scenario: In a tunnel a tube closes over the road
    When the road is built with its tunnels and bridges around 800 m
    Then from 905 m to 1095 m a line straight up from the road's centre meets a vault 4.5 to 7 m above it
    And from 905 m to 1095 m a level line 1.5 m above the road meets a wall within 5 m of the centre on either side
    And from 905 m to 1095 m a line straight down just beyond the road's edge meets the tunnel's floor within 0.2 m
    And from 905 m to 1095 m a kerb 0.1 to 0.3 m high runs along either wall, at least 0.75 m wide
    And at 850 m and at 1150 m a line straight up from the road's centre meets nothing

  Scenario: A tunnel's mouth lies in the open, framed by its portal
    When the road is built with its tunnels and bridges around 800 m
    And the terrain is loaded for the rider at 900 m
    Then 10 m into the tunnel the terrain lies under the road, to 0.3 m
    And 40 m into the tunnel the terrain lies above the tube
    And at either mouth of the tunnel a portal stands around the tube, at least 2 m wide

  Scenario: A bridge has a deck, railings and piers
    When the road is built with its tunnels and bridges around 1400 m
    Then from 1505 m to 1595 m a level line 0.5 m above the road meets a railing within 1.5 m beyond the road's edge on either side
    And at 1450 m and at 1650 m a level line 0.5 m above the road meets nothing within 5 m of the centre
    And from 1505 m to 1595 m a line straight down from the road's edge meets the deck within 1.5 m
    And under the bridge piers stand at most 40 m apart, reaching at least 30 m down
