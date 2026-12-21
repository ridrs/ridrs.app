# SPDX-License-Identifier: CC-BY-SA-4.0
Feature: Seashore in the Video2GPX landscape
  Scenario: A coarse coastal strip meets the same beach across two tiles
    Given a Video2GPX beach with missing laser samples, a measured cliff and a high inland point
    Then the sea meets the low beach without columns in the grid or cut triangles
    And the coastal correction preserves the measured cliff and inland point
    And the beach material fades inland beyond the cut cells

  Scenario: The mapped sea continues beyond the detailed terrain
    Given a low coarse headland overlapping mapped sea outside the corridor
    Then the coarse terrain stays below the sea and its dry neighbour takes the beach material
    And shallow water also fades into deep blue across the offshore triangles
