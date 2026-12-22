@ui
Feature: The app's areas as a clickable preview
  The main menu across the top has two areas by the rider's intent: Ride (the main screen, with
  the tiles and the routes) and Training (docs/ideas/main-menu-structure.md, ADR 0120). The
  device status, Settings, the garage and the profile (Me) are global actions at the right of the
  menu. Every area and every global screen is a plugin of its own: an area is shown under the menu
  in the main screen's content area, a global
  screen in a dialog over the page that is shown, so it leaves the navigation as it is (ADR 0058,
  ADR 0071). In this early alpha most of their content is a placeholder, marked "Preview" so that
  nobody takes it for a working feature (ADR 0059).

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-devices, ui-area-ride, ui-route-profile, ui-area-training, ui-area-me, ui-garage, ui-settings" together with a test device plugin "test-device"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The menu offers the two areas
    Then the menu offers "Ride, Training" in this order
    And the menu entry "Ride" is the current page

  Scenario: The desktop menu marks the current area with light along the divider
    Then the menu entry "Ride" is the current page
    And the current area has a soft glow along the divider without a frame
    When I press "Training"
    Then the menu entry "Training" is the current page
    And the current area has a soft glow along the divider without a frame

  Scenario: An area opens under the menu
    When I press "Training"
    Then the "training" screen is shown
    And the slot "main/menu" contains the contribution "ui-main-menu/menu"
    And the menu entry "Training" is the current page
    And the screen is marked as a preview
    When I press "Ride"
    Then the "main" screen is shown
    And the menu entry "Ride" is the current page

  Scenario: Training opens under a big picture that credits its photographer
    When I press "Training"
    Then the "training" screen is shown
    And the screen shows the picture "pictures/hero.jpg" across the top
    And the screen shows the heading "Training" over the picture
    And the picture's credits read "Photo: Munbaik Cycling Clothing, Unsplash"

  Scenario: The top bar offers the global actions
    Then the top bar offers "Devices, Settings, Garage, Profile" in this order

  Scenario Outline: A global action opens its screen in a dialog over the page, and Back closes it
    When I press "Training"
    And I press "<action>"
    Then the "<screen>" screen is shown in a dialog over the "training" screen
    And the menu entry "Training" is the current page
    When I press Back
    Then the "training" screen is shown
    And no dialog is shown
    And the menu entry "Training" is the current page

    Examples:
      | action   | screen   |
      | Devices  | setup    |
      | Settings | settings |
      | Garage   | garage   |
      | Profile  | me       |

  Scenario: Close closes the dialog and keeps the page
    When I press "Training"
    And I press "Settings"
    And I press "Close"
    Then the "training" screen is shown
    And no dialog is shown

  Scenario: A global action over Ride keeps the tiles beneath the dialog
    When I press "Profile"
    Then the "me" screen is shown in a dialog over the "main" screen
    And the menu entry "Ride" is the current page
    And the tile "ui-area-ride/routes" is shown on the main screen

  Scenario: Ride searches within the page
    When I type "alp" into "Search"
    And I press "Filters"
    Then the "main" screen is shown
    And no dialog is shown
    And the menu entry "Ride" is the current page
    And ridrs has no plugin "ui-search"

  Scenario: The arrows stay in the dialog, and Back gives the focus back to its action
    When I move the focus to "Settings"
    And I press Enter
    Then the "settings" screen is shown in a dialog over the "main" screen
    When I press the arrow key "Down"
    Then the focus is on "Close"
    When I press the arrow key "Up"
    Then the focus is on "Close"
    When I press the arrow key "Down"
    Then the focus is on "General"
    When I press Back
    Then no dialog is shown
    And the focus is on "Settings"

  Scenario: The global actions stay on a narrow screen without the greeting
    Given the main screen is 400 px wide
    Then the top bar is not shown
    And the top bar offers "Devices, Settings, Garage, Profile" in this order

  Scenario: The arrows walk through the menu, then the global actions, then the tiles
    When I press the arrow key "Down"
    Then the focus is on "Ride"
    When I press the arrow key "Down"
    Then the focus is on "Training"
    When I press the arrow key "Down"
    Then the focus is on "Devices"
    When I press the arrow key "Down"
    And I press the arrow key "Down"
    Then the focus is on "Garage"
    When I press the arrow key "Down"
    Then the focus is on "Profile"
    When I press the arrow key "Down"
    Then the focus is on "Search"

  Scenario: No area asks to save
    When I press "Ride"
    Then the page offers no "Save" button
    When I press "Training"
    Then the page offers no "Save" button
    When I press "Profile"
    Then the page offers no "Save" button
    When I press Back
    And I press "Settings"
    Then the page offers no "Save" button

  Scenario: Ride offers no map, pacers or groups
    Then the tile "ui-area-ride/routes" is shown on the main screen
    And the page shows the section "Worlds and routes"
    And the page shows no "Map, pacers and groups"

  Scenario: Today shows no weekly goal
    Then the tile "ui-area-ride/routes" is shown on the main screen
    And the page shows no "Weekly goal"

  Scenario: Ride offers no free-ride tile and no ride again: a free ride starts from a route
    Then the tile "ui-area-ride/routes" is shown on the main screen
    And the main screen's layout places none of the tiles "ui-tile-ride-start/ride-start, ui-area-ride/ride-again"
    And ridrs has no plugin "ui-tile-ride-start"
    And the manifest of "ui-area-ride" contributes no "ride-again"
    And the page offers no "Start ride" button

  Scenario: Me offers no weekly goal, achievements, account or subscription
    When I press "Profile"
    Then the page shows the section "Training zones" and no section "Achievements"
    And the page shows no "Weekly goal"
    And the page shows no "Account and subscription"

  Scenario: The areas do not know each other or the main screen
    Then the manifest and the client of "ui-area-ride" mention none of "ui-main-screen, ui-area-training, ui-area-me, ui-search"
    And the manifest and the client of "ui-area-training" mention none of "ui-main-screen, ui-area-ride, ui-area-me, ui-search"
