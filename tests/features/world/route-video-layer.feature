@phase-10
Feature: On the Mac the videos along a route are shown by the native layer
  The route world shows the videos along a GPX route (ADRs 0155, 0157) by the native layer below
  the page where the app has one (ADR 0144), as the video world does (ADR 0158). There is one
  layer: it is opened with the video of the piece the rider is in, or else of the next piece
  ahead, and fed from the keyframe at or before that piece's first second, which it holds until
  the rider gets there. The road in 3D lies above the layer: it fades out where the layer shows
  the video and fades in where the road comes. The pieces of one video share the layer. At a cut
  to another video the layer is opened anew; the canvas draws the last 100 m before the cut too,
  so that it holds the picture until the layer shows the next video. Where the layer is missing,
  or fails, the canvas shows the videos as before.

  The route runs 3 km due north. Its video "col" covers 1000 m to 2500 m, from second 30 to
  second 330; it is filmed from 850 m on at 5 m/s, 10 frames per second, a keyframe every 2 s.

  Background:
    Given a route 3 km due north with the video "col" from 1000 m to 2500 m, seconds 30 to 330, filmed from 850 m on at 5 m/s

  Scenario: Without a native layer the videos are drawn in the canvas
    Given the app offers no native video layer
    When the rider rides from 900 m to 1100 m at 36 km/h
    Then the layer was never opened
    And at 1050 m the canvas draws the video "col"

  Scenario: The layer is opened with the next video ahead and holds its first second
    Given the app offers the native video layer
    When the rider rides from 0 m to 900 m at 36 km/h
    Then the layer was opened once, with "col"
    And it got the samples from 30 s on, each once, in decoding order
    And every timetable gives 30 s
    And at 800 m the road shows

  Scenario: Once the layer shows the video the road fades out and the canvas draws nothing
    Given the app offers the native video layer
    When the rider rides from 900 m to 1000 m at 36 km/h
    And the native layer reports that it shows the video
    And the rider rides from 1000 m to 1100 m at 36 km/h
    Then at 1050 m the layer shows the video "col"
    And at 1050 m the canvas draws nothing

  Scenario: The layer gets the video time of the presented distance
    Given the app offers the native video layer
    When the rider rides from 1100 m to 1400 m at 36 km/h
    Then at every display time the timetables give the second of "col" at the distance, within 2 ms

  Scenario: Beyond its stretch the layer holds the last second, the road comes back and the layer closes
    Given the app offers the native video layer
    When the rider rides from 2300 m to 2400 m at 36 km/h
    And the native layer reports that it shows the video
    And the rider rides from 2400 m to 2600 m at 36 km/h
    Then every timetable from 2500 m on gives 330 s
    And at 2550 m the road shows
    And the layer was closed once, after the road was back for 0.5 s

  Scenario: The pieces of one video share the layer
    Each piece is read by a reader of its own (ADR 0157): beyond the road between them the layer
    is flushed and fed from the next piece's reader.

    Given the video "col" cuts from 1600 m to 1905 m after its second 150
    And the app offers the native video layer
    When the rider rides from 1500 m to 1550 m at 36 km/h
    And the native layer reports that it shows the video
    And the rider rides from 1550 m to 2000 m at 36 km/h
    Then the layer was opened once, with "col"
    And at 1700 m the road shows
    And at 1950 m the layer shows the video "col"
    And the layer was flushed once, and after the flush it got the samples from 150 s on

  Scenario: At a cut to another video the canvas holds the picture while the layer opens the next one
    Given the video "pass" from 2500 m to 3000 m, seconds 0 to 100, filmed from 2500 m on at 5 m/s
    And the app offers the native video layer
    When the rider rides from 2300 m to 2350 m at 36 km/h
    And the native layer reports that it shows the video
    And the rider rides from 2350 m to 2550 m at 36 km/h
    Then at 2380 m the layer shows the video "col"
    And at 2450 m the layer shows the video "col" and the canvas draws it too
    And at 2510 m the canvas draws the video "pass"
    And the layer was opened twice, with "col" and then "pass"
    And the layer was closed once

  Scenario: A layer that fails hands the videos back to the canvas for the rest of the ride
    Given the video "pass" from 2500 m to 3000 m, seconds 0 to 100, filmed from 2500 m on at 5 m/s
    And the app offers the native video layer
    When the rider rides from 1100 m to 1150 m at 36 km/h
    And the native layer reports that it shows the video
    And the native layer fails with "decoder error"
    And the rider rides from 1150 m to 2600 m at 36 km/h
    Then at 1200 m the canvas draws the video "col"
    And at 2550 m the canvas draws the video "pass"
    And the layer was opened once, with "col"
    And the route world told that the native layer failed with "decoder error"

  Scenario: Changing routes while the first video is still opening
    Given the app offers the native video layer
    When the rider changes route during the native open of "col"
    Then the old route releases the window before the next video opens
    And the old open cannot close the next route's video
