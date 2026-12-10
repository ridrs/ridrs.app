Feature: The road view sees a route as a video's camera saw it
  To build a world along a route and check it against the route's videos (brief 21, stage 1),
  the road view (`@ridrs/road-view`) is drawn as the camera of a video saw the road, not as the
  rider's eye: through a lens mounted on a car, at a height above the road and to the side of its
  line, turned, tilted and rolled against the road's direction, with its own field of view. Tilted
  means against the road: a camera on a car climbs and falls with the road. Drawn in classes, each
  of sky, terrain and road has a flat colour, so a picture can be compared with a segmented frame
  of the video. A video's lens is found from the skylines (ADR 0165): where the terrain meets the
  sky in the video's frames against where it meets the sky in the road view, robust against the
  trees and roofs that hide the skyline in a frame. This only draws and measures: no ride reads it.

  The route runs from 46.5° N, 10° E at 1000 m due north for 2 km, climbing 5 %.

  Background:
    Given a GPX route due north for 2000 m from 46.5° N, 10° E at 1000 m, climbing 5 %, a point every 5 m

  Scenario: A lens mounted on a car
    When the road view is seen at 500 m through a lens 1.4 m above the road and 1.5 m right of its line, turned 3° right, tilted 2° up and rolled 1° clockwise
    Then the eye lies 1.4 m above the road's line and 1.5 m to its right, within 1 cm
    And the view looks 3° right of the road's direction, within 0.01°
    And the view rises 2° more steeply than the road climbs, within 0.01°
    And the view's top leans 1° to the right, within 0.01°

  Scenario: A lens set straight looks along the road
    When the road view is seen at 500 m through a lens 1.6 m above the road, set straight
    Then the view looks along the road's direction and climbs as the road does, within 0.01°

  Scenario: A pixel and its direction are one another's
    When the road view is seen at 500 m through a lens of 50° vertical field of view, 1.4 m above the road, turned 3° right, tilted 2° down and rolled 1° clockwise, in a picture of 1280 × 720
    Then every 37th pixel's direction lands on that pixel again, within 0.01 px
    And the picture's centre looks in the lens's direction

  Scenario: Each class has its own colour and reads back from a blended edge
    Then the road view draws the classes "sky, terrain, road, building, tree" each in a colour of its own
    And a pixel of each class's colour reads as that class, also blended 30 % with any other class's colour

  Scenario: The view is scored against a segmented frame, class by class
    Given a segmented frame 10 × 10 with sky in rows 0 to 3, forest in rows 4 to 5, building in rows 6 to 7 and road in rows 8 to 9
    And the view in classes 10 × 10 with sky in rows 0 to 4, tree in row 5, building in rows 6 to 7 and road in rows 8 to 9
    Then the overlap of the sky is 0.8, of the trees 0.5, of the buildings 1 and of the road 1
    And the terrain, which neither shows, has no overlap
    And the frame's classes are those video2gpx's segmentation writes, in its order

  Scenario: The skyline of a picture of classes
    Given a picture of classes 64 × 36: sky above row 10 in columns 0 to 31 and above row 20 in columns 32 to 63, terrain below, and terrain up to the top in columns 40 to 43
    Then its skyline lies at row 10 in columns 0 to 31 and at row 20 in columns 32 to 39 and 44 to 63
    And columns 40 to 43 have no skyline

  Scenario: The lens of a video is found from its skylines
    Given a ridge of mountains far around the route, its crest between 4° and 14° above the horizon
    And a video filmed through a lens of 52° vertical field of view, 1.4 m above the road and 1.5 m right of its line, turned 2° right, tilted 4° down and rolled 1.5° clockwise
    And its frames every 100 m from 0 m to 1900 m, in pictures of 640 × 360, each turned up to 1° and tilted up to 0.5° more than the lens
    And in each frame trees hide the skyline in a fifth of its columns
    When the lens is fitted from the frames' skylines and the road view's, starting from 60°, set straight
    Then the field of view is found within 0.3°
    And the turn, the tilt and the roll are found within 0.1°
    And each frame's own turn and tilt are found within 0.1°
    And the skyline's median error is below 1 px, the hidden columns left out
