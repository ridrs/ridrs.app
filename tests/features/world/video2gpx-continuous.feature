# SPDX-License-Identifier: AGPL-3.0-or-later
Feature: Review a continuous Video2GPX ride before sending it to Scenic
  Scenario: A stopped camera cuts to the road beyond the bend
    Given the first Video2GPX shot stops at 400 m and the second starts at 500 m
    Then the Video2GPX preview at 390 m shows second 69
    And the Video2GPX preview has no frame at 400 m or 499 m
    And the Video2GPX preview at 500 m shows second 72

  Scenario: An existing result is linked without replacing the video
    Given a local Video2GPX recording of "ABCDEFGHIJK"
    Then only its matching Scenic job can be attached

  Scenario: A change of trim invalidates a reviewed road
    Given the first Video2GPX shot stops at 400 m and the second starts at 500 m
    Then a different trim cannot reuse its road approval
