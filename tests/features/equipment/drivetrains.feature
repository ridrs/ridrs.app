@fake-timers
Feature: Each drivetrain shifts like its groupset
  A bicycle's drivetrain names its shifting system, and a shift does what the groupset's controls
  do (brief 19). The controller's left and right shift buttons are the left and right controls:
  - Shimano Di2 and Campagnolo wireless with two chainrings: left moves the front, right the rear.
  - SRAM AXS with two chainrings: one paddle at a time shifts the rear (right harder, left easier,
    whichever of its buttons is pressed); both paddles together switch the chainring. The shift
    comes when the paddles are let go, so a press of both is not taken for a shift of the rear.
    Compensating moves the rear against a front shift; sequential runs the right and left paddles
    through the groupset's sequence of gears, switching the chainring where it says.
  - One chainring: both sides shift the rear; SRAM AXS keeps its paddles (right harder, left easier).
  - A single-speed does not shift.
  The activity screen names the derailleur, whatever the groupset's controls.
  The drivetrains here are test drivetrains: their teeth are real, their shift maps are chosen for
  the scenarios, not the groupsets' defaults.

  Background:
    Given the ridrs physics plugins, "recording-session" and "ui-garage" together with a test device plugin "test-device", a probe plugin "test-ui" and the memory storage
    And the plugins "physics-trainer-load, control-virtual-gears" are loaded as well
    And a test controller "test-ride"
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started

  Scenario: SRAM AXS 2 × 12: one paddle shifts the rear, both paddles switch the chainring
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "manual" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 35 × 15
    When "test-ride" presses "shift-up-left" once
    Then the latest "drivetrain.gear-changed" event shows 35 × 17
    When "test-ride" presses "shift-down-left" once
    Then the latest "drivetrain.gear-changed" event shows 35 × 19
    When "test-ride" presses "shift-up-left" and "shift-up-right" together
    Then the latest "drivetrain.gear-changed" event shows 48 × 19
    When "test-ride" presses "shift-down-right" and "shift-down-left" together
    Then the latest "drivetrain.gear-changed" event shows 35 × 19

  Scenario: SRAM AXS 2 × 12 compensating: the rear moves against a front shift
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "compensating" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-left" and "shift-up-right" together
    Then the latest "drivetrain.gear-changed" event shows 48 × 19
    When "test-ride" presses "shift-up-left" and "shift-up-right" together
    Then the latest "drivetrain.gear-changed" event shows 35 × 17

  Scenario: SRAM AXS 2 × 12 sequential: the paddles run through the sequence
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "sequential" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 48 × 21
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 48 × 19
    When "test-ride" presses "shift-down-left" twice
    Then the latest "drivetrain.gear-changed" event shows 35 × 17

  Scenario: SRAM AXS 2 × 12: the activity screen names the derailleur
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "manual" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When the rider asks for a harder gear on the "front" derailleur in the activity screen
    Then the latest "drivetrain.gear-changed" event shows 48 × 17
    When the rider asks for a harder gear on the "rear" derailleur in the activity screen
    Then the latest "drivetrain.gear-changed" event shows 48 × 15

  Scenario: SRAM AXS 1 × 13: the paddles shift the rear, both together shift nothing
    Given a bicycle with the drivetrain "SRAM AXS 1 × 13, 46 / 10-46" in "manual" mode starting in 46 × 21 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-down-right" once
    Then the latest "drivetrain.gear-changed" event shows 46 × 19
    When "test-ride" presses "shift-up-left" twice
    Then the latest "drivetrain.gear-changed" event shows 46 × 24
    When "test-ride" presses "shift-up-left" and "shift-up-right" together
    And the rider asks for a harder gear on the "front" derailleur in the activity screen
    Then the latest "drivetrain.gear-changed" event shows 46 × 24

  Scenario: Shimano Di2 1 × 12: both shifters shift the rear
    Given a bicycle with the drivetrain "Shimano Di2 1 × 12, 40 / 10-45" in "manual" mode starting in 40 × 21 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-left" once
    Then the latest "drivetrain.gear-changed" event shows 40 × 18
    When "test-ride" presses "shift-down-right" twice
    Then the latest "drivetrain.gear-changed" event shows 40 × 24

  Scenario: Campagnolo Super Record Wireless 2 × 12: left moves the front, right the rear
    Given a bicycle with the drivetrain "Campagnolo Super Record Wireless 2 × 12, 48-32 / 10-29" in "manual" mode starting in 32 × 18 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-left" once
    Then the latest "drivetrain.gear-changed" event shows 48 × 18
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 48 × 16

  Scenario: Campagnolo Ekar 1 × 13: both sides shift the rear
    Given a bicycle with the drivetrain "Campagnolo Ekar 1 × 13, 40 / 9-42" in "manual" mode starting in 40 × 18 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-left" once
    Then the latest "drivetrain.gear-changed" event shows 40 × 16
    When "test-ride" presses "shift-down-right" 3 times
    Then the latest "drivetrain.gear-changed" event shows 40 × 25

  Scenario: A single-speed does not shift
    Given a bicycle with the drivetrain "single-speed 48 × 17" in "manual" mode starting in 48 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-right" once
    And "test-ride" presses "shift-down-left" once
    And the rider asks for a harder gear on the "rear" derailleur in the activity screen
    Then the latest "drivetrain.gear-changed" event shows 48 × 17
    And there was 1 "drivetrain.gear-changed" event in the ride

  Scenario: A ride shifted with the paddles of SRAM AXS replays identically
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "sequential" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    And "test-device" delivered only power 200 W every 0.25 s for 5 seconds
    When "test-ride" presses "shift-up-right" twice
    And "test-ride" presses "shift-up-left" and "shift-up-right" together
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    And "test-ui" publishes "activity.finish-requested" through the UI bridge
    And the recording is replayed
    Then the replay is identical
    And the replay compared all of the "activity.equipment", "drivetrain.gear-changed" and "physics.state" events of the ride
