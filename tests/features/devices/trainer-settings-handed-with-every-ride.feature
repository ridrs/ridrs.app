@phase-8 @fake-timers
Feature: The trainer choices are handed to every ride
  The settings plugin keeps the four trainer choices (who shifts, the virtual freewheel, the
  inertia compensation, the catch-up assist) and hands each to the ride as an input: when ridrs starts, when it
  changes, and at the start of every ride, so that a recording of any ride holds them and a
  replay repeats them. A choice is not handed over a second time because another one changed.

  Background:
    Given the ridrs plugins "activity-session, ui-settings" together with a test device plugin "test-device"
    And the host has started

  Scenario: Each choice is handed over once at host start
    Then the input "trainer.shifting-chosen" has been handed over 1 times
    And the input "trainer.freewheel-chosen" has been handed over 1 times
    And the input "trainer.compensation-chosen" has been handed over 1 times
    And the input "trainer.catch-up-chosen" has been handed over 1 times

  Scenario: Every ride gets all four again, without a toggle in between
    When "test-device" publishes "activity.start-requested"
    Then the input "trainer.shifting-chosen" has been handed over 2 times
    And the input "trainer.freewheel-chosen" has been handed over 2 times
    And the input "trainer.compensation-chosen" has been handed over 2 times
    And the input "trainer.catch-up-chosen" has been handed over 2 times
    When "test-device" publishes "activity.finish-requested"
    And "test-device" publishes "activity.start-requested"
    Then the input "trainer.compensation-chosen" has been handed over 3 times
    And the input "trainer.freewheel-chosen" has been handed over 3 times
    And the input "trainer.catch-up-chosen" has been handed over 3 times

  Scenario: Changing one choice does not hand the others over again
    When the UI bridge calls "trainer.set-freewheel" with '{"enabled":true}'
    Then the input "trainer.freewheel-chosen" has been handed over 2 times
    And the input "trainer.compensation-chosen" has been handed over 1 times
    And the input "trainer.shifting-chosen" has been handed over 1 times
    When the UI bridge calls "trainer.set-compensation" with '{"enabled":true}'
    Then the input "trainer.compensation-chosen" has been handed over 2 times
    And the input "trainer.freewheel-chosen" has been handed over 2 times
    When the UI bridge calls "trainer.set-shifting" with '{"mode":"trainer"}'
    Then the input "trainer.shifting-chosen" has been handed over 2 times
    And the input "trainer.compensation-chosen" has been handed over 2 times
    And the input "trainer.freewheel-chosen" has been handed over 3 times
    And the input "trainer.catch-up-chosen" has been handed over 1 times
    When the UI bridge calls "trainer.set-catch-up" with '{"enabled":true}'
    Then the input "trainer.catch-up-chosen" has been handed over 2 times
    And the input "trainer.compensation-chosen" has been handed over 2 times
    And the input "trainer.freewheel-chosen" has been handed over 3 times
    And the input "trainer.shifting-chosen" has been handed over 2 times

  @connections5
  Scenario: Switching who shifts with the freewheel off leaves its effective input alone
    When the UI bridge calls "trainer.set-shifting" with '{"mode":"trainer"}'
    Then the input "trainer.shifting-chosen" has been handed over 2 times
    And the input "trainer.freewheel-chosen" has been handed over 1 times
    When the UI bridge calls "trainer.set-freewheel" with '{"enabled":true}'
    And the UI bridge calls "trainer.set-shifting" with '{"mode":"app"}'
    Then the input "trainer.freewheel-chosen" has been handed over 3 times
