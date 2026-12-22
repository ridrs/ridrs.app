@ui @mobile-menu
Feature: Navigation in the mobile main app
  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-devices, ui-area-ride, ui-area-training, ui-area-me, ui-garage, ui-settings, ui-recycle-bin" together with a test device plugin "test-device"
    And the host has started
    And the main screen is 400 px wide
    And the mobile ridrs UI is shown

  Scenario: Areas stay in the bottom bar while Back closes the actions first
    Then the bottom navigation offers "Ride, Training"
    And the mobile actions are closed
    When I press "Training"
    And I press "Menu"
    Then the mobile actions offer "Devices, Garage, Profile, Settings, Trash"
    When I press Back
    Then the mobile actions are closed
    And the focus is on "Menu"
    And the "training" screen is shown
    And the menu entry "Training" is the current page

  Scenario: A device dialog opened from the menu returns to the same page
    When I press "Menu"
    And I press "Devices"
    Then the "setup" screen is shown in a dialog over the "main" screen
    When I press Back
    Then the mobile actions are closed
    And the focus is on "Menu"

  Scenario: The bin is available in the menu even in landscape
    Given the main screen is 900 px wide
    When I press "Menu"
    And I press "Trash"
    Then the "trash" screen is shown
    And the mobile actions are closed
    And the bottom navigation offers "Ride, Training"
