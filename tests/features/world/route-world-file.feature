Feature: The world along a route, built from data
  A route may have a world file beside its GPX and its terrain (ADR 0168, brief 21 stage 2):
  buildings and single trees in a corridor around the route, as vector tiles in one PMTiles file,
  written by video2gpx route-world. A building's footprint comes from OpenStreetMap, its height
  from the surface model over the terrain model (nDSM), its roof from OpenStreetMap where it is
  tagged, else gable. Trees are the surface model's peaks over 3 m outside buildings. The world
  is only drawn: the ride keeps its GPX.

  The test world (tests/fixtures/terrain), along the test route (2 km due north from 46.5° N,
  10° E): a house 30 m east of the road at 300 m, 10 by 12 m, 8 m high, tagged with a hip roof;
  a hall 40 m west of the road at 600 m, 20 by 40 m, 6 m high, untagged; a row of trees 20 m
  high 15 m east of the road from 1200 m to 1400 m, 10 m apart; a tree 450 m east of the road at
  1300 m; a house 1.5 km east of the road at 1000 m.

  Background:
    Given the test route with its terrain and world files

  Scenario: Buildings stand where OpenStreetMap has them, as high as the surface model shows
    When the world is read around 450 m
    Then the world has a building 30 m east of the road at 300 m, 10 by 12 m, 8 m high to 0.5 m, with a hip roof
    And the world has a building 40 m west of the road at 600 m, 20 by 40 m, 6 m high to 0.5 m, with a gable roof

  Scenario: A building stands on the terrain
    When the world is read around 450 m
    And the terrain is loaded around 450 m
    Then the building at 300 m stands on the lowest ground under its walls, to 0.3 m

  Scenario: Trees are the surface model's peaks
    When the world is read around 1300 m
    Then the world has 21 trees 15 m east of the road from 1200 m to 1400 m, 10 m apart, each 20 m high to 1 m
    And no tree stands within a building

  Scenario: The world reaches only as far as its corridors
    When the world is read around 1300 m
    Then the world has no tree 450 m east of the road at 1300 m
    But it has a building 1.5 km east of the road at 1000 m

  Scenario: The world's sources are credited
    Then the world's credits are "© OpenStreetMap contributors" and "DSM test, CC BY 4.0"
    And the world file is offered under the ODbL

  Scenario: A route without a world file has no buildings and no trees
    When a route without a world file is read around 450 m
    Then the world has no building and no tree
