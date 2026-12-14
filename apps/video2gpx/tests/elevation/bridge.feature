# SPDX-License-Identifier: AGPL-3.0-or-later
Feature: Riding over a short bridge
  Scenario: The climb starts at the exit
    Given a level bridge followed by a 4 percent climb
    When the road profile is calculated from terrain alone
    Then the 50 metre grade ending at the bridge exit is within 0.5 points of 0 percent
    And the 50 metre grade starting at the bridge exit is within 0.5 points of 4 percent

  Scenario: Saving the calculated profile for a ride
    Given a GPX with sub-second samples and an extra standstill point
    When I export the calculated elevations
    Then every point has the height at its position on the route
