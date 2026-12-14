# SPDX-License-Identifier: AGPL-3.0-or-later
Feature: Riding a steady grade across a series of bridges
  Scenario Outline: The terrain grid follows the bank above and below the road
    Given a road with a steady <grade> percent grade along a steep bank
    When Video2GPX calculates the profile through three nearby bridges
    Then each 200 metre grade across the crossing stays within 2 percentage points of the road grade

    Examples:
      | grade |
      | 4     |
      | -4    |

  Scenario: Inspecting a blended section in the elevation chart
    Given the multi-source model contributes 30 percent of the estimate
    When I inspect the elevation method
    Then the method shows "Mehrquellenmodell 30 % · P13 70 %"
