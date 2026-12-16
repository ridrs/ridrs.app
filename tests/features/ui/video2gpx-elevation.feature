@ui
Feature: Compare the Video2GPX result with the route hint
  Scenario: The video starts partway along a GPX climb
    Given a Video2GPX result descending at 4 percent
    When its GPX track climbs from 90 to 110 metres over 200 metres
    Then halfway through the result the reference is 100 metres at 10 percent
    And the calculated grade stays at -4 percent

  Scenario: The route hint contains no elevations
    Given a Video2GPX result descending at 4 percent
    When its GPX route contains coordinates only
    Then there is no reference profile
    And the calculated grade stays at -4 percent

  Scenario: A missing height separates two ramps
    Given a Video2GPX result descending at 4 percent
    When its GPX route has an empty elevation between two ramps
    Then neither reference height nor grade crosses the gap
    And the calculated grade stays at -4 percent

  Scenario: Following a GPX route backwards without a downloaded elevation model
    Given a Video2GPX result without a calculated profile
    When its GPX route climbs in the opposite direction
    Then halfway through the result the reference is 0 metres at -10 percent

  Scenario: A locally installed road axis spans the bridge
    Given a Video2GPX result descending at 4 percent
    When its GPX track climbs from 90 to 110 metres over 200 metres
    Then a station with a full road axis contribution reports "3D-Straßenachse"
    And a station with a zero road axis contribution reports "Mehrquellenmodell"
    And the calculated grade stays at -4 percent

  Scenario: Inspect a reconstructed alignment and an underpass
    Then a fused Video2GPX station using "path" reports "Verbundene 3D-Straßenachse"
    And a fused Video2GPX station using "underpass" reports "Unterführung · LiDAR und Video"
    And a fused Video2GPX station using "lidar" reports "LiDAR-Ankerlinie"

  Scenario: Visit each disputed elevation section once
    Then Video2GPX jumps across contiguous height warnings and wraps to the first

  Scenario: Compare a proposed correction without changing the saved ride
    Then a Video2GPX preview changes height and grade only in the working copy

  Scenario: Correct a disputed crest with individual measurements
    Then Video2GPX honours trusted heights, ignores excluded samples and undoes the last edit

  Scenario: Return to unresolved conflicts after committing a correction
    Then Video2GPX skips automatic, manual and retained decisions in the open queue

  Scenario: Preview a single automatic solution before accepting it
    Then Video2GPX previews only the recommended line and exposes the largest change

  Scenario: Decline an uncertain elevation change
    Then Video2GPX recommends keeping the saved profile when a change has no support

  Scenario: Compare a ride without opening all the measurement layers
    Then the compact Video2GPX charts show the GPX and confidence but hide raw measurements
    And the compact Video2GPX charts remember road and LiDAR choices across detail changes

  Scenario: Review low confidence elevation decisions without a fixed count
    Then Video2GPX shows the least confident decisions first on short and long routes

  Scenario: Leave already resolved elevation decisions out of the review
    Then confident corrections and saved choices require no Video2GPX action

  Scenario: Inspect a LiDAR replacement after an implausible road grade
    Then a fused Video2GPX station using "lidar_grade" reports "LiDAR · unplausible Achsensteigung"

  Scenario: Inspect an automatic correction supported by road cross sections
    Then Video2GPX labels the LiDAR cross sections without requesting another review
