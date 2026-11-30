# SPDX-License-Identifier: CC-BY-SA-4.0
Feature: Positions use the video's playback clock
  Scenario: A variable-rate recording holds a frame before a landmark
    Given a ten fps video with missing frames and a flash at two seconds
    When the motion extractor reads the recording
    Then the flash starts at video second 2

  Scenario: A camera edit jumps backwards along the road
    Given a refined straight drive with an intro and a backwards cut
    When the drive is exported for Incyclist
    Then the GPX omits the intro and keeps both sides of the cut at their video times

  Scenario: Motion timestamps are rounded when written to the CSV
    Given alternating turns measured over disjoint windows at NTSC frame rate
    When the route builder assigns the recorded pair midpoints to the turns
    Then every turn contains exactly the frame pairs that measured it

  Scenario: A recording starts and ends partway along a long road
    Given the first and last matched positions are inside a kilometre-long road
    When the local refiner constructs the search corridor
    Then its endpoints are the matched positions rather than the road junctions

  Scenario: Corresponding bends are early and late within the same recording
    Given alternating video turns and mapped turns with different local delays
    When the refiner snaps unambiguous turn landmarks
    Then the filmed turns hit their mapped positions without changing the ends or a gap
