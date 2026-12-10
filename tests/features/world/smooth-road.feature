Feature: The road of a GPX route is smooth
  A route's GPX is often an OSM way resampled every 5 m (video2gpx route-elevation): straight
  pieces with corners at OSM's nodes, heights rounded to 0.1 m. The road view (`@ridrs/road-view`,
  ADR 0154) draws it along a line smoothed over the route's distance (ADR 0160), so its edges have
  no corners and the rider's eye neither bobs nor jerks, as in a video of a real road. The line
  only draws: physics, recording and FIT keep the GPX. The road is built on a grid of the route's
  distance, so a road built anew is the same road, and the next one is built ahead, a little in
  each frame.

  The way starts at 46.5° N, 10° E at 1000 m: 200 m due north, then a curve to the right of 90°
  in corners of 6° every 20 m, then 500 m due east. It climbs 1 %, its heights rounded to 0.1 m.

  Background:
    Given a GPX route like an OSM way: 200 m due north, a curve to the right of 90° in corners of 6° every 20 m, then 500 m due east, a point every 5 m, climbing 1 % with heights rounded to 0.1 m

  Scenario: The road's edges have no corners
    When the road is built around 0 m
    Then from cross section to cross section along the curve the road turns by at most 1°
    And the road's centre lies within 1 m of the GPX

  Scenario: The rider's eye does not bob on rounded heights
    When the rider rides from 0 m to 950 m at 8 m/s, 60 frames a second
    Then from frame to frame the eye's vertical speed changes by less than 0.01 m/s

  Scenario: The rider rides on the right, in a cyclist's line
    When the rider rides from 0 m to 950 m at 8 m/s, 60 frames a second
    Then on the straights and in the curve the eye stays 0.5 to 0.8 m from the road's right edge
    And the view looks ahead along the right side of the road, not across it

  Scenario: The view turns into the curve without jerks
    When the rider rides from 0 m to 950 m at 8 m/s, 60 frames a second
    Then the view's turn rate changes by less than 5° per second per second

  Scenario: A road built anew is the same road
    When the road is built around 101 m and around 400 m
    Then where both reach, their cross sections lie at the same distances of the route and within 1 mm of each other

  Scenario: The next road is built ahead, a little in each frame
    When the rider rides from 0 m to 950 m at 8 m/s, 60 frames a second
    Then after the first frame no frame builds more than 200 m of road
    And every frame has the road from 60 m behind the rider to 1500 m ahead, as far as the route goes

  Scenario: The plain under the road moves without a jump
    When the rider rides from 0 m to 950 m at 8 m/s, 60 frames a second
    Then from frame to frame the plain moves by less than 0.01 m
