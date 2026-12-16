@phase-10
Feature: A rider turns onto another video at a junction
  Where another video route on the device can be turned onto (ADR 0169), the video world shows a
  card as the rider comes near: from 300 m ahead, or 30 s at the rider's speed if that is more.
  It lists the ways in the order they leave, left to right, with the current route chosen.
  "Straight on" in the examples means staying on the straight probe route.
  The rider may choose another way until 50 m ahead; from there the choice holds. Passing the
  junction with another way chosen turns the ride onto that route, joined where the junction lies
  on it. Back leaves the card and rides straight on. A way whose video is not ready to be joined in
  the middle is not offered.

  Background:
    Given the video route has a junction at 2000 m with "Col de Menée" to the left joined at 10900 m and "Valdrome" to the right joined at 950 m

  Scenario: Far from the junction no card shows
    When the rider is at 1600 m at 5 m/s
    Then no junction card shows

  Scenario: Near the junction the card shows with Straight on chosen
    When the rider is at 1750 m at 5 m/s
    Then the junction card offers "Col de Menée, Straight on, Valdrome"
    And "Straight on" is chosen

  Scenario: A fast rider sees the card 30 s ahead
    When the rider is at 1600 m at 15 m/s
    Then the junction card offers "Col de Menée, Straight on, Valdrome"

  Scenario: Passing the junction with a way chosen turns onto it
    Given the rider is at 1750 m at 5 m/s
    And the rider chooses "Col de Menée"
    When the rider is at 2000.5 m at 5 m/s
    Then the ride turns onto "Col de Menée" joined at 10900 m
    And no junction card shows

  Scenario: Riding on without choosing stays on the route
    Given the rider is at 1750 m at 5 m/s
    When the rider is at 2001 m at 5 m/s
    Then the ride does not turn

  Scenario: From 50 m ahead the choice holds
    Given the rider is at 1750 m at 5 m/s
    And the rider chooses "Valdrome"
    And the rider is at 1960 m at 5 m/s
    When the rider chooses "Col de Menée"
    Then the junction card offers "Valdrome"
    And the ride turns onto "Valdrome" joined at 950 m once the rider is at 2001 m

  Scenario: Back leaves the card and rides straight on
    Given the rider is at 1750 m at 5 m/s
    And the rider chooses "Valdrome"
    When the rider leaves the card with Back
    And the rider is at 1800 m at 5 m/s
    Then no junction card shows
    And the ride does not turn once the rider is at 2001 m

  Scenario: A way whose video is not ready is not offered
    Given the video of "Valdrome" is not ready to be joined in the middle
    When the rider is at 1750 m at 5 m/s
    Then the junction card offers "Col de Menée, Straight on"

  Scenario: A junction without a ready way shows no card
    Given the video of "Valdrome" is not ready to be joined in the middle
    And the video of "Col de Menée" is not ready to be joined in the middle
    When the rider is at 1750 m at 5 m/s
    Then no junction card shows

  Scenario: Returning before a passed junction offers it again
    Given the rider is at 1750 m at 5 m/s
    And the rider is at 2002 m at 5 m/s
    When the rider is at 1780 m at 5 m/s
    Then the junction card offers "Col de Menée, Straight on, Valdrome"
    And "Straight on" is chosen
    When the rider chooses "Col de Menée"
    Then the ride turns onto "Col de Menée" joined at 10900 m once the rider is at 2001 m

  Scenario: A backward jump clears a previously held turn
    Given the rider is at 1750 m at 5 m/s
    And the rider chooses "Valdrome"
    And the rider is at 1960 m at 5 m/s
    When the rider is at 1500 m at 5 m/s
    Then no junction card shows
    When the rider is at 1750 m at 5 m/s
    Then "Straight on" is chosen

  Scenario: No stale button remains when all ways disappear
    Given the rider is at 1750 m at 5 m/s
    And the video of "Valdrome" is not ready to be joined in the middle
    And the video of "Col de Menée" is not ready to be joined in the middle
    When the rider is at 1800 m at 5 m/s
    Then no junction card shows

  Scenario: A ready junction is visible even if a closer one has no ready video
    Given an earlier junction at 1850 m has only an unavailable way
    When the rider is at 1750 m at 5 m/s
    Then the junction card offers "Col de Menée, Straight on, Valdrome"

  @ui
  Scenario: Round buttons identify both routes when the current video bends right
    Given the current video continues right and "Valdrome" goes straight
    When the rider is at 1750 m at 5 m/s
    Then the lower left junction buttons show "Col de Menée, Valdrome, Grimone" pointing "left, straight, right"
    And the focused junction button is "Grimone"
    And the turn controls show only arrows
    When the rider focuses the junction button for "Valdrome"
    Then the only turn tooltip shows "Valdrome" and "10.0 km"
    And the ride turns onto "Valdrome" joined at 950 m once the rider is at 2001 m

  @ui
  Scenario: Turn details follow the rider's choice without changing the route on focus of the U-turn
    Given the rider is at 1750 m at 5 m/s
    Then the lower left junction buttons show "Col de Menée, Grimone, Valdrome" pointing "left, straight, right"
    When the rider clicks the current video arrow
    Then the only turn tooltip shows "Grimone" and "Stay on route"
    When the rider focuses the junction button for "Col de Menée"
    Then the only turn tooltip shows "Col de Menée" and "10.0 km"
    When the rider focuses the U-turn arrow
    Then the only turn tooltip shows "Turn round" and "R"
    When the rider leaves the turn controls
    Then the turn controls show only arrows
    And the ride turns onto "Col de Menée" joined at 10900 m once the rider is at 2001 m
