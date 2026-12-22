# SPDX-License-Identifier: AGPL-3.0-or-later
Feature: Riding the grade of the laser scanned road terrace
  Heights come from the terrace the road lies on. Where the laser has a gap, only the grade comes from elsewhere.

  Scenario Outline: The route from the video lies beside the road
    Given a road with a steady <grade> percent grade on a terrace in a steep slope
    And the route wanders up to 3 metres to either side of the road
    When Video2GPX calculates the laser profile
    Then each 50 metre grade stays within 1 percentage points of the road grade
    And the heights stay within 0.5 metres of the terrace

    Examples:
      | grade |
      | 5     |
      | -5    |

  Scenario: The 3D road axis bridges a gap in the laser data
    Given a road with a steady 5 percent grade on a terrace in a steep slope
    And the laser data has a gap of 300 metres in which the road climbs a hump
    And a 3D road axis 2 metres higher than the laser
    When Video2GPX calculates the laser profile
    Then the heights stay within 1 metres of the terrace
    And the method inside the gap is "axis_grade"
    And the method outside the gap is "terrace"

  Scenario: No 3D road axis at the gap
    Given a road with a steady 5 percent grade on a terrace in a steep slope
    And the laser data has a gap of 300 metres
    When Video2GPX calculates the laser profile
    Then no 5 metre step at the edge of the gap is steeper than 10 percent
    And the method inside the gap is "terrain"

  Scenario: The laser shows the valley below a bridge
    Given a road with a steady 5 percent grade on a terrace in a steep slope
    And a bridge of 60 metres over a valley 12 metres deep
    When Video2GPX calculates the laser profile
    Then the heights stay within 1 metres of the terrace

  Scenario: A short stretch of the laser lies on another level
    Given a road with a steady 5 percent grade on a terrace in a steep slope
    And the laser shows a level 9 metres lower for 40 metres
    When Video2GPX calculates the laser profile
    Then the heights stay within 1 metres of the terrace

  Scenario: Spanish heights in whole metres keep the earlier method
    Given a road in Spain with heights in whole metres
    When Video2GPX calculates the profile with and without terraces
    Then both profiles are identical

  Scenario: Inspecting the methods in the elevation chart
    Then the method "terrace" reads "LiDAR-Terrasse"
    And the method "axis_grade" reads "Steigung der 3D-Straßenachse"
