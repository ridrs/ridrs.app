# SPDX-License-Identifier: CC-BY-SA-4.0
Feature: Inspect a project reconstruction in the Godot world
  Scenario: A continuous five-minute ride has one surface at each segment boundary
    Given a Variant A ride from 29 to 329 seconds
    Then the displayed parts at 29, 43.99, 44, 240 and 329 seconds are 0, 0, 1, 14 and 19
    And it has no mesh at 28 or 330 seconds
  Scenario: Changing the time before the transfer finishes
    Given a Variant A ride from 29 to 329 seconds
    When I seek from 45 to 240 seconds and the earlier transfer finishes last
    Then Godot only receives the mesh for part 14
  Scenario: Decoding a coloured triangle
    Given a Variant A ride from 29 to 329 seconds
    Then the triangle keeps its positions, indices and RGB
    And a truncated mesh or an invalid vertex index is rejected
  Scenario: Another project's track cannot be used
    Given a Variant A ride from 29 to 329 seconds
    Then a different project or an incomplete camera path is rejected
  Scenario: A continuous fused landscape is fixed across all video intervals
    Given a Variant A ride from 29 to 329 seconds
    Then a fused landscape must match that project and the entire ride
    And its terrain attributes and its surveyed road height reach Godot intact
    And an incomplete landscape cannot replace the original
  Scenario: Compare a second fusion without replacing the first
    Given a Variant A ride from 29 to 329 seconds
    Then Fusion 2 and its comparison read different revisions of the same ride
    And a mismatched second revision is rejected independently
  Scenario: Camera and processing stage are independent
    Given a Variant A ride from 29 to 329 seconds
    Then the available world stages are LiDAR with road, Variant A and each installed fusion
    And moving along the route selects the matching reconstruction interval by distance
