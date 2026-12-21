# SPDX-License-Identifier: CC-BY-SA-4.0
Feature: Inspect the landscape beyond the video corridor
  Scenario: Separate the evidence layers at a fixed view
    Given a mapped hillside with an orchard and a two-storey house
    When I build the distant landscape twice
    Then the same trees and window openings appear on both passes
    And the roof and the facade can be inspected without the orchard

  Scenario: Missing ground
    Given a mapped hillside with an orchard and a two-storey house
    When the distant terrain has no elevation
    Then no distant geometry floats over the gap

  Scenario: Surveyed eaves beside the carriageway
    Given a surveyed roof at the edge of a hillside road
    When I build the distant landscape twice
    Then the measured eaves follow the median terrain datum without a blanket setback
    And a footprint crossing the pavement is excluded

  Scenario: Two wings with different roof levels
    Given a low wing meeting a higher building along a roof step
    When I build the distant landscape twice
    Then the roof step has a closed wall and no window extends above its wing
