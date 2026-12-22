Feature: Every video route on the device knows where others can be turned onto
  A rider on a video route can turn onto another video route at a junction (ADR 0169). No one
  keeps a list: every video route on the device whose track is there takes part by itself. Its
  junctions are found from the tracks' geometry, where another track crosses it, forks off a
  road they shared or starts on it, and are kept as the app state `route.junctions` by the
  offer's key. A route ridden against this one, or with less than 1 km left after the junction,
  is no junction; a route that runs the same road the other way can instead be turned round onto,
  joined where the rider is, while at least 1 km of it is left (ADR 0170); so can the route itself where it rides its own road
  back, at least 200 m further along it (ADR 0171). The index is kept in the
  media place, so that a start with the same routes
  finds nothing again.

  Here the media folder is real; a probe source offers the routes in it, each a straight road.

  Background:
    Given the route junctions are kept by "route-junctions" for the routes of the probe source "probe-routes"

  Scenario: A continuous video turns and reverses along its untimed road
    Given the probe source has a continuous eastbound video with a different camera track
    And the probe source has the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    And the probe source has the video route "west" from 4000 m east 0 m north to 0 m east 0 m north
    When the host has started
    Then the route "probe-routes/east" has a junction at 2000 m onto "probe-routes/north" leaving to the left, joined at 2000 m
    And at 2500 m the route "probe-routes/east" can be turned round onto "probe-routes/west", joined at 1500 m

  Scenario: Two routes that cross know their junction
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    When the host has started
    Then the route "probe-routes/east" has a junction at 2000 m onto "probe-routes/north" leaving to the left, joined at 2000 m
    And the route "probe-routes/north" has a junction at 2000 m onto "probe-routes/east" leaving to the right, joined at 2000 m

  Scenario: A route ridden the other way is no junction
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "west" from 4000 m east 0 m north to 0 m east 0 m north
    When the host has started
    Then the route "probe-routes/east" has no junctions
    And the route "probe-routes/west" has no junctions

  Scenario: A route with less than 1 km left after the junction is no junction
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "short" from 2000 m east -2000 m north to 2000 m east 800 m north
    When the host has started
    Then the route "probe-routes/east" has no junctions

  Scenario: A route that is not on the device takes no part
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source offers the video route "north" for download only
    When the host has started
    Then the route "probe-routes/east" has no junctions
    And the route "probe-routes/north" is not in the junctions

  Scenario: A new download brings its junctions
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the host has started
    When the probe source gets the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    Then the route "probe-routes/east" has a junction at 2000 m onto "probe-routes/north" leaving to the left, joined at 2000 m

  Scenario: A removed route takes its junctions along
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    And the host has started
    When the probe source removes the video route "north"
    Then the route "probe-routes/east" has no junctions
    And the route "probe-routes/north" is not in the junctions

  Scenario: The same routes at the next start are not looked at again
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    And the host has started
    And the route "probe-routes/east" has a junction at 2000 m onto "probe-routes/north" leaving to the left, joined at 2000 m
    When the host has started again
    Then the route "probe-routes/east" has a junction at 2000 m onto "probe-routes/north" leaving to the left, joined at 2000 m
    And the stored junction index was not written again

  Scenario: A route ridden the other way can be turned round onto
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "west" from 4000 m east 0 m north to 0 m east 0 m north
    When the host has started
    Then at 2500 m the route "probe-routes/east" can be turned round onto "probe-routes/west", joined at 1500 m
    And at 1500 m the route "probe-routes/west" can be turned round onto "probe-routes/east", joined at 2500 m

  Scenario: Turning round needs 1 km of the other route left
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "west" from 4000 m east 0 m north to 0 m east 0 m north
    When the host has started
    Then at 3500 m the route "probe-routes/west" can be turned round onto "probe-routes/east", joined at 500 m
    But at 500 m the route "probe-routes/east" cannot be turned round

  Scenario: A crossing route cannot be turned round onto
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    When the host has started
    Then at 2000 m the route "probe-routes/east" cannot be turned round

  Scenario: A route that rides its own road back can be turned round onto itself
    Given the probe source has the video route "pass" out 3000 m east and back on the other lane
    When the host has started
    Then at 1500 m the route "probe-routes/pass" can be turned round onto "probe-routes/pass", joined at 4505 m
    And at 4005 m the route "probe-routes/pass" can be turned round onto "probe-routes/pass", joined at 2000 m
    But at 2950 m the route "probe-routes/pass" cannot be turned round

  Scenario: Staying turns left while another video continues straight
    Given the probe source has the video route "bend" turning left after 2000 m east
    And the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    When the host has started
    Then the route "probe-routes/bend" has a junction at 2000 m onto "probe-routes/east" leaving straight, joined at 2000 m
    And staying on "probe-routes/bend" at the junction points left
    And staying on "probe-routes/east" at the junction points straight

  @route-renderer
  Scenario: Changing the renderer preserves a route's junctions, reversals and cached track
    Given the probe source has the video route "east" from 0 m east 0 m north to 4000 m east 0 m north
    And the probe source has the video route "north" from 2000 m east -2000 m north to 2000 m east 2000 m north
    And the probe source has the video route "west" from 4000 m east 0 m north to 0 m east 0 m north
    And the host has started
    And the route "probe-routes/east" has a junction at 2000 m onto "probe-routes/north" leaving to the left, joined at 2000 m
    And at 2500 m the route "probe-routes/east" can be turned round onto "probe-routes/west", joined at 1500 m
    When the probe source uses "other-renderer/landscape" for "east" on the next start
    And the host has started again
    Then the route "probe-routes/east" has the same junctions and reversals as before
    And the route "probe-routes/north" has a junction at 2000 m onto "probe-routes/east" leaving to the right, joined at 2000 m
    And the stored junction index was not written again
