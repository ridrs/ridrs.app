@ui @notifications
Feature: Notifications at the bottom of the main screen
  Something important that asks for the rider's decision is shown in a card at the bottom of the
  main screen, over the page (ADR 0268). The first one is the interrupted ride (ADR 0057). It
  stays while the rider changes the page, until they decide or put it off with "Later". Beneath a
  dialog, the briefing and the open mobile menu it is out of reach. The layout of ui-main-screen
  names the notifications, and the first one is on top.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-area-ride, ui-area-training, ui-route-profile, ui-landscape-demo, ui-devices, ui-briefing, ui-workout-chart, ui-ride-recovery" together with a test recorder
    And the host has started
    And the main screen is 1400 px wide

  Scenario: Without anything to say there is no notification
    Given the ridrs UI is shown
    Then no notification is shown

  Scenario: The interrupted ride is a notification, not a tile
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    Then the notification "Your last ride was interrupted" is shown with "12 min · 5.20 km"
    And the main screen's layout places none of the tiles "ui-ride-recovery/interrupted-ride"
    And the focus is on "Continue ride"

  Scenario: The notification stays while the rider changes the page
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I press "Training"
    Then the "training" screen is shown
    And the notification "Your last ride was interrupted" is shown with "12 min · 5.20 km"

  Scenario: A notification does not take the focus from a rider who is moving through the page
    Given the ridrs UI is shown
    When I move the focus to "Training"
    And the test recorder finds an interrupted ride of 12 min and 5.2 km
    Then the notification "Your last ride was interrupted" is shown with "12 min · 5.20 km"
    And the focus is on "Training"

  Scenario: The arrows reach every action of the notification
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I move the focus to "Training"
    And I move the focus to "Continue ride"
    And I move the focus to "Finish ride"
    And I move the focus to "Later"
    And I press Enter
    Then no notification is shown

  Scenario: Later puts the ride off until the next start and leaves it as it is
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I press "Later"
    Then no notification is shown
    When I press "Training"
    Then no notification is shown
    And the test recorder was not asked to finish a ride

  Scenario: Another ride is offered although one was put off
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I press "Later"
    And the test recorder finds an interrupted ride of 30 min and 14 km
    Then the notification "Your last ride was interrupted" is shown with "30 min · 14.00 km"

  Scenario: Finishing the ride takes the notification away
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I press "Finish ride"
    Then no notification is shown

  Scenario: An action that fails leaves the notification to try again
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the test recorder cannot finish a ride
    And the ridrs UI is shown
    When I press "Finish ride"
    Then the notification "Your last ride was interrupted" is shown with "12 min · 5.20 km"
    And the notification's "Finish ride" can be pressed

  Scenario: Beneath a dialog the notification is out of reach
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I press "Devices"
    Then the "setup" screen is shown in a dialog over the "main" screen
    And the notifications are out of reach
    When I press Back
    Then the notifications are in reach

  Scenario: Beneath the briefing the notification is out of reach
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the ridrs UI is shown
    When I press "Demo course"
    And I press "Go"
    Then the "briefing" screen is shown
    And the notifications are out of reach

  Scenario: Beneath the open mobile menu the notification is out of reach
    Given the test recorder found an interrupted ride of 12 min and 5.2 km
    And the main screen is 400 px wide
    And the mobile ridrs UI is shown
    When I press "Menu"
    Then the notifications are out of reach
    When I press Back
    Then the notifications are in reach
