Feature: The terrain around a GPX route
  The road view of a GPX route (`@ridrs/road-view`, ADR 0154) draws the real terrain around the
  road where the route has a terrain file (ADR 0163, docs/formats/ridrs-route-terrain-v1.md):
  heights from the best elevation models video2gpx has, the road burned in along the road view's
  line. Near the rider the terrain is drawn fine, far from it coarse, in pieces that meet without
  gaps. A route without a terrain file is drawn on the plain, as before. The terrain only draws:
  physics, recording and FIT keep the GPX.

  The test route (tests/fixtures/terrain, written by video2gpx route-terrain): 2 km due north
  from 46.5° N, 10° E, climbing 5 % from 1000 m, in a valley whose sides rise 20 % on either side,
  covered by 15 m of trees, with a tunnel from 0.9 to 1.1 km.

  Background:
    Given the test route with its terrain file

  Scenario: The road lies on the terrain
    When the terrain is loaded for the rider at 500 m
    Then within 5 m of the road the terrain lies 0.1 m under the road, to 0.3 m
    And 300 m east of the road the terrain is the valley's side with its trees, to 1 m

  Scenario: The view loads the terrain itself, frame by frame
    # The route world and the road window only ask for the pieces every frame; nothing loads before.
    When the view asks for the pieces around the rider at 500 m, frame by frame, nothing loaded before
    Then within 50 frames every piece around the rider has its heights

  Scenario: Over a tunnel the mountain stays
    When the terrain is loaded for the rider at 1000 m
    Then above the road at 1000 m the terrain lies more than 10 m above the road

  Scenario: Near the rider the terrain is drawn fine, far from it coarse
    When the terrain is loaded for the rider at 500 m
    Then within 200 m of the eye the terrain's points are at most 4 m apart
    And beyond 5 km of the eye they are more than 20 m apart
    And the terrain's pieces cover the ground around the eye once, without overlapping

  Scenario: The pieces of the terrain meet without gaps
    When the terrain is loaded for the rider at 500 m
    Then along every edge of a piece its skirt reaches below the neighbouring piece

  Scenario: The terrain is drawn as far as it reaches, the plain only without it
    When the terrain is loaded for the rider at 500 m
    Then the view draws no plain, sees 30 km and fogs at 8 km
    But a route without a terrain file is drawn on the plain, seeing 4 km and fogging at 1.4 km

  Scenario: The terrain's sources are credited
    Then the terrain's credits are "Copernicus test" and "DTM test, CC BY 4.0"
