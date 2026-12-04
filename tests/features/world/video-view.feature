@phase-10
Feature: On the Mac a route's video is shown by a native layer below the page
  On the Mac the app shows a route's video in a native layer below the web view (ADR 0144). The
  layer decodes the samples itself and shows each frame when its timebase reaches the frame's
  time. The video world keeps the rest: its worker reads and demuxes the video and it sends the
  layer the samples ahead. Whenever a physics batch arrives, it computes a timetable: the video time
  at every display time as far as the presented state is known, as segments of a rate. The layer
  sets its timebase from the timetable on every tick of the display. Where the layer is missing,
  or while it does not show the video, the video world draws the video in its canvas as before.

  Background:
    Given a route video filmed at 20 km/h

  Scenario: The layer shows the video time the canvas would show
    When the rider rides at 24 km/h for 10 s
    Then at every display time the timetables give the video time the canvas shows, within 2 ms

  Scenario: A rider who speeds up gets the video time the canvas would show
    When the rider speeds up from 10 km/h to 40 km/h over 10 s
    Then at every display time the timetables give the video time the canvas shows, within 2 ms

  Scenario: A steady ride gets one rate per timetable, not one per sample
    When the rider rides at 24 km/h for 10 s
    Then every timetable from 150 ms into the ride on has one segment
    And its rate is 1.2

  Scenario: A timetable reaches as far as the presented state is known
    When the rider rides at 24 km/h for 10 s
    Then every timetable ends 150 ms after its newest sample

  Scenario: Beyond its timetable the video holds
    When the rider rides at 24 km/h for 2 s
    Then 500 ms after the last timetable's end it gives the video time at its end

  Scenario: The lead-in plays in the timetable at the rate of the display
    Given the route starts 20 s into its video
    When the rider waits at the start for 5 s
    Then every timetable from 150 ms into the ride on plays the video at the rate 1

  Scenario: The layer gets every sample once, in decoding order, from the keyframe before the start
    Given a 30 s video at 60 frames per second with a keyframe every 2 s
    When the video world shows the video from 5 s to 9 s
    Then the layer got the samples from 4 s on, each once, in decoding order
    And it never had more than 3 s of video ahead of the shown time

  Scenario: A jump flushes the layer and feeds it from the keyframe before the new time
    Given a 30 s video at 60 frames per second with a keyframe every 2 s
    When the video world shows the video from 5 s to 6 s and then from 15 s to 16 s
    Then the layer was flushed once
    And after the flush it got the samples from 14 s on

  Scenario: Without a layer the video is drawn in the canvas
    Given the app has no native video layer
    When the video world shows the route
    Then the video is drawn in the canvas

  Scenario: Once the layer shows the video the canvas draws nothing
    Given the app has a native video layer
    When the video world shows the route
    And the layer reports that it shows the video
    Then the video is shown by the layer
    And the canvas draws nothing

  Scenario: A layer that fails during a ride hands the video back to the canvas
    Given the app has a native video layer
    When the video world shows the route
    And the layer reports that it shows the video
    And the layer fails with "decoder error"
    Then the video is drawn in the canvas
    And the video world told that the native layer failed with "decoder error"
