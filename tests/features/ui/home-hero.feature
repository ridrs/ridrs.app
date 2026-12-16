@ui
Feature: A picture behind the greeting
  Today opens with a picture across its top: behind the greeting and the first row of tiles, it
  fades into the page beneath them. The main screen only places it (`backdrop` in its layout);
  the top bar's plugin fills it. The picture is the one of the next ride's route. Without a next
  route, or for a route without a picture, it is one of ridrs' five daily landscapes, which
  needs no credits. A route's picture shows its credits, as its license asks.

  A route can bring a wide picture made for this place, its subject on the right, clear of the
  next ride (ADR 0133). It is shown before the route's picture and keeps its right side in every
  window. A picture made by AI says so in place of the route's credits: the route's author did not
  make it. A picture that does not load, as without a network, gives way to the next one.

  Here the routes are fixtures: "Coast at dawn" has a picture, "Plain loop" has none, "Pass at
  dusk" has an AI-made wide picture besides its own, and "Lake road" only an AI-made small one.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-next-ride, ui-area-training" together with a test device plugin "test-device"
    And the hero fixture routes are installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The configured plugin fills the backdrop
    Then the slot "main/backdrop" contains the contribution "ui-main-top-bar/hero"

  Scenario: Without a next ride the picture is ridrs' own
    Then the hero shows ridrs' own picture
    And the hero shows no credits

  @fake-timers
  Scenario: A random landscape stays for the local day and changes at midnight
    Given the local time is "2026-12-31 23:59"
    When I reload the UI
    Then I remember the hero landscape
    When I reload the UI
    And 59 seconds pass
    Then the hero still shows the remembered landscape
    When 1 second passes
    Then the hero shows a different landscape
    And I remember the hero landscape
    When the next ride's route is "Coast at dawn"
    Then the hero shows the route's picture "coast-at-dawn.jpg"
    When the next ride holds no route any more
    Then the hero still shows the remembered landscape

  Scenario: The next ride's route brings its picture and its credits
    When the next ride's route is "Coast at dawn"
    Then the hero shows the route's picture "coast-at-dawn.jpg"
    And the hero's credits read "Photo: Ada Example, Example Pictures, CC-BY-4.0"
    When the next ride holds no route any more
    Then the hero shows ridrs' own picture

  Scenario: A route without a picture leaves ridrs' own
    When the next ride's route is "Plain loop"
    Then the hero shows ridrs' own picture

  Scenario: A wide picture made by AI is shown from its right, and says what it is
    When the next ride's route is "Pass at dusk"
    Then the hero shows the route's picture "pass-hero.jpg"
    And the hero keeps the right side of its picture
    And the hero's credits read "AI-generated picture, not a photo of the route"

  Scenario: A route's own picture keeps its place
    When the next ride's route is "Coast at dawn"
    Then the hero shows the route's picture "coast-at-dawn.jpg"
    And the hero keeps the middle of its picture

  Scenario: A small picture made by AI says what it is, too
    When the next ride's route is "Lake road"
    Then the hero shows the route's picture "lake-tile.jpg"
    And the hero's credits read "AI-generated picture, not a photo of the route"

  Scenario: A picture that does not load gives way to the next one, with its own credits
    When the next ride's route is "Pass at dusk"
    And the hero's picture "pass-hero.jpg" does not load
    Then the hero shows the route's picture "pass.jpg"
    And the hero keeps the middle of its picture
    And the hero's credits read "Photo: Ada Example, Example Pictures, CC-BY-4.0"
    When the hero's picture "pass.jpg" does not load
    Then the hero shows the route's picture "pass-tile.jpg"
    And the hero's credits read "AI-generated picture, not a photo of the route"
    When the hero's picture "pass-tile.jpg" does not load
    Then the hero shows ridrs' own picture
    And the hero shows no credits

  Scenario: The picture stays on Today: another screen in the content area has none
    When I press "Training"
    Then the "training" screen is shown
    And the hero is not shown
