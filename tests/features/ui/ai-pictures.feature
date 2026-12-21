@ui
Feature: Pictures made by AI say so
  A route's pictures can be made by AI (ADR 0133): they show what its region looks like, not the
  route itself. Wherever the app shows one, it says so: on the route's card, in its details and in
  the briefing. A picture that is not made by AI has no such label. Summit names that come from
  OpenStreetMap are credited where they are listed. The hero's label: home-hero.feature.

  Here the routes are fixtures: the small picture of "Pass at dusk" is made by AI and its full one
  is not, "Lake road" has only an AI-made one, and "Coast at dawn" none.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-area-ride, ui-route-profile, ui-briefing, ui-next-ride" together with a test device plugin "test-device"
    And the hero fixture routes are installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: A route's card says that its picture is made by AI
    When I press "Ride"
    Then the route "Pass at dusk" reads "AI picture"
    And the route "Lake road" reads "AI picture"
    And the route "Coast at dawn" does not read "AI picture"

  Scenario: The details say so for the picture they show
    When I press "Ride"
    And I press "Lake road"
    Then the route details read "AI-generated picture, not a photo of the route"

  Scenario: The details of a route whose own picture they show have no such label, and credit OpenStreetMap for its summits
    When I press "Ride"
    And I press "Pass at dusk"
    Then the route details do not read "AI-generated picture"
    And the route details read "Names of summits: © OpenStreetMap contributors, ODbL"

  Scenario: Names that are not from OpenStreetMap do not credit it
    When I press "Ride"
    And I press "Coast at dawn"
    Then the route details do not read "OpenStreetMap"

  Scenario: The briefing marks the pictures made by AI
    When I press "Ride"
    And I press "Lake road"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    Then the briefing marks the picture of "Lake road" as made by AI
    And the briefing marks the picture of "Pass at dusk" as made by AI
    And the briefing does not mark the picture of "Coast at dawn" as made by AI
    And the briefing explains "AI: AI-generated picture, not a photo of the route"

  Scenario: An unavailable picture in the selection falls back to the route icon
    When I press "Ride"
    And I press "Lake road"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And the selection picture of "Lake road" fails to load
    Then the selection shows the route icon for "Lake road"
    And the briefing does not mark the picture of "Lake road" as made by AI
    And the selection marks "Lake road"
