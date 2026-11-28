@ui
Feature: The main menu
  The menu runs across the top of the main screen (ADR 0120): the brand, one entry per area, and
  the global actions at its right; there is no menu at the side, also on a narrow screen. Every
  entry is a contribution of the plugin that owns the area, so the menu does not know them. Ride is
  the main screen: the greeting and the tiles, then the routes. A route opens its details in the
  content area, and Ride stays the current page. The screens that the main screen's layout names
  (the areas) are shown in its content area instead of the tiles, so the menu stays where it is and
  marks that screen's entry as the current page.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-tile-ride-start, ui-devices, ui-area-ride, ui-route-profile, ui-landscape-demo" together with a test device plugin "test-device"
    And the host has started
    And the ridrs UI is shown

  Scenario: The menu offers the areas of other plugins, and Ride is the main screen
    Then the menu offers "Ride" in this order
    And the menu entry "Ride" is the current page
    And the "main" screen is shown

  Scenario: The menu runs across the top, beside the global actions
    Then the menu and the global actions are in one bar across the top of the main screen

  Scenario: The menu stays at the top on a narrow screen
    Given the main screen is 400 px wide
    Then the menu and the global actions are in one bar across the top of the main screen

  Scenario: Ride shows the tiles, then the routes
    Then the main screen shows the tiles:
      | tile                          | columns |
      | ui-tile-ride-start/ride-start | 12      |
      | ui-devices/devices            | 6       |
      | ui-area-ride/ride-again       | 6       |
      | ui-area-ride/routes           | 12      |

  Scenario: A route opens its details, Ride stays the current page, and Back returns to the tiles
    When I press "Demo course"
    Then the "ride" screen is shown
    And the menu entry "Ride" is the current page
    And the main screen shows no tiles
    When I press Back
    Then the "main" screen is shown
    And the menu entry "Ride" is the current page
    And the tile "ui-area-ride/routes" is shown on the main screen

  Scenario: The menu keeps the focus while an area opens
    When I move the focus to "Ride"
    And I press Enter
    Then the "main" screen is shown
    And the focus is on "Ride"

  Scenario: The menu does not know its entries
    Then the manifest and the client of "ui-main-menu" mention none of "ui-area-ride, ui-devices, setup, Today"
