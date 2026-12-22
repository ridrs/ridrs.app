Feature: Show nearby OpenStreetMap roads in the Video2GPX landscape
  Scenario: Compare two laser terraces without changing the ride
    Given a Video2GPX route and two separate side roads with LiDAR heights
    Then the preview paves each side road at its own height and leaves the gap open
    And the route profile matches the same input without side roads
    And only the side roads use the landscape pavement material

  Scenario: Keep terrain between two nearby roads at different heights
    Given two nearly parallel side roads on separate terraces
    Then the slope between their shoulders changes continuously without a vertical jump

  Scenario: Preserve the measured bank of a side road in a coarse landscape
    Given a level eight metre grid and a side road with measured banks
    Then only the nearby slope follows the two laser measurements

  Scenario: A tight switchback keeps a continuous inside shoulder
    Given a side road with a tight reversing bend
    Then every swept shoulder has a convex footprint

  Scenario: A diagonal street crosses the terrain grid
    Given a gently sloping side road across the terrain grid
    Then tiny clipped triangles do not tilt the lighting of the verge

  Scenario: A side road rounds a crest between laser stations
    Given a side road climbing onto a short level terrace
    Then the street softens the grade changes without crossing the measured levels
