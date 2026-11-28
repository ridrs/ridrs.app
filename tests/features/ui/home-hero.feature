@ui
Feature: A picture behind the greeting
  Today opens with a picture across its top: behind the greeting and the first row of tiles, it
  fades into the page beneath them. The main screen only places it (`backdrop` in its layout);
  the top bar's plugin fills it. The picture is the one of the next ride's route. Without a next
  route, or for a route without a picture, it is ridrs' own picture of a mountain road, which
  needs no credits. A route's picture shows its credits, as its license asks.

  Here the routes are fixtures: "Coast at dawn" has a picture, "Plain loop" has none.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-tile-ride-start, ui-next-ride, ui-area-training" together with a test device plugin "test-device"
    And the hero fixture routes are installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The configured plugin fills the backdrop
    Then the slot "main/backdrop" contains the contribution "ui-main-top-bar/hero"

  Scenario: Without a next ride the picture is ridrs' own
    Then the hero shows ridrs' own picture
    And the hero shows no credits

  Scenario: The next ride's route brings its picture and its credits
    When the next ride's route is "Coast at dawn"
    Then the hero shows the route's picture "coast-at-dawn.jpg"
    And the hero's credits read "Photo: Ada Example, Example Pictures, CC-BY-4.0"
    When the next ride holds no route any more
    Then the hero shows ridrs' own picture

  Scenario: A route without a picture leaves ridrs' own
    When the next ride's route is "Plain loop"
    Then the hero shows ridrs' own picture

  Scenario: The picture stays on Today: another screen in the content area has none
    When I press "Training"
    Then the "training" screen is shown
    And the hero is not shown
