@fake-timers
Feature: Each drivetrain shifts like its groupset
  A bicycle's drivetrain names its shifting system, and a shift does what the groupset's controls
  do (brief 19). The controller's left and right shift buttons are the left and right controls:
  - Shimano Di2 and Campagnolo wireless with two chainrings: left moves the front, right the rear.
  - SRAM AXS with two chainrings: one paddle at a time shifts the rear (right harder, left easier,
    whichever of its buttons is pressed); both paddles together switch the chainring. A paddle
    shifts the rear once the paddle window has passed without the other paddle; the other paddle
    within the window makes it a front shift instead.
    Compensating moves the rear against a front shift; sequential runs the right and left paddles
    through the groupset's sequence of gears, switching the chainring where it says.
  - One chainring: both sides shift the rear; SRAM AXS keeps its paddles (right harder, left easier)
    and shifts at once, with no window to wait for.
  - Holding a button shifts the rear again after the groupset's start delay and then at its
    interval, up to its maximum, until the button is let go; the front shifts once.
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

  Scenario: SRAM AXS 1 × 13: each paddle shifts the rear on its own, never the front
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

  Scenario: Holding the right paddle of SRAM AXS shifts on until it is let go
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "manual" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" holds "shift-up-right" for 1 seconds
    Then the latest "drivetrain.gear-changed" event shows 35 × 12
    And there were 5 "drivetrain.gear-changed" events in the ride

  Scenario: Holding a Di2 shifter shifts the rear on, the front once
    Given a bicycle with the drivetrain "Shimano Di2 2 × 12, 50-34 / 11-34" in "manual" mode starting in 34 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" holds "shift-up-right" for 1 seconds
    Then the latest "drivetrain.gear-changed" event shows 34 × 13
    When "test-ride" holds "shift-up-left" for 1 seconds
    Then the latest "drivetrain.gear-changed" event shows 50 × 13

  Scenario: Holding Ekar's lever sweeps up to three sprockets easier, the thumb button one harder
    Given a bicycle with the drivetrain "Campagnolo Ekar 1 × 13, 40 / 9-42" in "manual" mode starting in 40 × 18 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" holds "shift-down-right" for 1 seconds
    Then the latest "drivetrain.gear-changed" event shows 40 × 30
    When "test-ride" holds "shift-up-right" for 1 seconds
    Then the latest "drivetrain.gear-changed" event shows 40 × 25

  Scenario: Without multi-shift a held button shifts once
    Given a bicycle with the drivetrain "Campagnolo Super Record Wireless 2 × 12, 48-32 / 10-29" in "manual" mode starting in 32 × 18 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" holds "shift-up-right" for 1 seconds
    Then the latest "drivetrain.gear-changed" event shows 32 × 16

  Scenario: A ride with held buttons replays identically
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "sequential" mode starting in 35 × 33 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    And "test-device" delivered only power 200 W every 0.25 s for 3 seconds
    When "test-ride" holds "shift-up-right" for 1 seconds
    And "test-device" delivers only power 200 W every 0.25 s for 3 seconds
    And "test-ride" holds "shift-down-left" for 1 seconds
    And "test-ui" publishes "activity.finish-requested" through the UI bridge
    And the recording is replayed
    Then the replay is identical
    And the replay compared all of the "activity.equipment", "drivetrain.gear-changed" and "physics.state" events of the ride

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

  Scenario: A paddle pressed before a ride and let go in it shifts nothing, live and on replay
    Given a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "manual" mode starting in 35 × 17 was handed to the next ride
    And "test-ui" published "activity.start-requested" through the UI bridge
    And "test-ui" published "activity.finish-requested" through the UI bridge
    And a bicycle with the drivetrain "SRAM AXS 2 × 12, 48-35 / 10-33" in "manual" mode starting in 35 × 17 was handed to the next ride
    When "test-ride" presses down "shift-up-right"
    And "test-ui" publishes "activity.start-requested" through the UI bridge
    And "test-ride" lets go of every button
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    Then the latest "drivetrain.gear-changed" event shows 35 × 17
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 35 × 15
    When "test-ui" publishes "activity.finish-requested" through the UI bridge
    And the recording is replayed
    Then the replay is identical
    And the replay compared all of the "activity.equipment", "drivetrain.gear-changed" and "physics.state" events of the ride

  Scenario Outline: The garage offers <groupset> with its chainrings and cassettes
    The teeth are the groupsets' published ones: chainrings smallest first, sprockets largest first.

    Given the garage holds a bicycle with the groupset "<groupset>", the chainrings "<chainrings>" and the cassette "<cassette>"
    When ridrs restarted
    Then the bicycle handed to the next ride has the groupset "<groupset>", the chainrings "<chainring teeth>" and the sprockets "<sprocket teeth>"

    Examples:
      | groupset                              | chainrings | cassette | chainring teeth | sprocket teeth                         |
      | shimano-di2-2x12                      | 50-34      | 11-34    | 34 50           | 34 30 27 24 21 19 17 15 14 13 12 11    |
      | shimano-di2-2x12                      | 52-36      | 11-30    | 36 52           | 30 27 24 21 19 17 16 15 14 13 12 11    |
      | shimano-grx-di2-1x12                  | 40         | 10-45    | 40              | 45 40 36 32 28 24 21 18 16 14 12 10    |
      | shimano-grx-di2-1x12                  | 42         | 10-51    | 42              | 51 45 39 33 28 24 21 18 16 14 12 10    |
      | sram-axs-2x12                         | 48-35      | 10-33    | 35 48           | 33 28 24 21 19 17 15 14 13 12 11 10    |
      | sram-axs-2x12                         | 43-30      | 10-36    | 30 43           | 36 32 28 24 21 19 17 15 13 12 11 10    |
      | sram-axs-2x12                         | 50-37      | 10-28    | 37 50           | 28 24 21 19 17 16 15 14 13 12 11 10    |
      | sram-axs-2x12                         | 46-33      | 10-30    | 33 46           | 30 27 24 21 19 17 15 14 13 12 11 10    |
      | sram-xplr-axs-1x13                    | 42         | 10-46    | 42              | 46 38 32 28 24 21 19 17 15 13 12 11 10 |
      | sram-eagle-axs-1x12                   | 32         | 10-52    | 32              | 52 42 36 32 28 24 21 18 16 14 12 10    |
      | sram-eagle-axs-1x12                   | 34         | 10-50    | 34              | 50 42 36 32 28 24 21 18 16 14 12 10    |
      | campagnolo-super-record-wireless-2x12 | 48-32      | 10-29    | 32 48           | 29 26 23 20 18 16 15 14 13 12 11 10    |
      | campagnolo-super-record-wireless-2x12 | 50-34      | 10-25    | 34 50           | 25 23 21 19 17 16 15 14 13 12 11 10    |
      | campagnolo-super-record-wireless-2x12 | 45-29      | 10-27    | 29 45           | 27 24 21 19 17 16 15 14 13 12 11 10    |
      | campagnolo-ekar-1x13                  | 40         | 9-42     | 40              | 42 36 30 25 21 18 16 14 13 12 11 10 9  |
      | campagnolo-ekar-1x13                  | 38         | 9-36     | 38              | 36 31 27 23 20 18 16 14 13 12 11 10 9  |
      | single-speed                          | 46         | 17       | 46              | 17                                     |

  Scenario: An option the groupset does not offer is its default
    Given the garage holds a bicycle with the groupset "sram-axs-2x12", the chainrings "52-36" and the cassette "11-34"
    When ridrs restarted
    Then the bicycle handed to the next ride has the groupset "sram-axs-2x12", the chainrings "35 48" and the sprockets "33 28 24 21 19 17 15 14 13 12 11 10"

  Scenario: SRAM AXS 2 × 12 from the garage runs its sequence and switches the chainring at its shift point
    Given the garage holds a bicycle with the groupset "sram-axs-2x12", the chainrings "46-33" and the cassette "10-33" in "sequential" mode starting in 33 × 21
    And ridrs restarted
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 46 × 28
    When "test-ride" presses "shift-down-left" once
    Then the latest "drivetrain.gear-changed" event shows 33 × 21

  Scenario: A groupset without synchronized shifting rides in manual mode
    Given the garage holds a bicycle with the groupset "shimano-grx-di2-1x12", the chainrings "40" and the cassette "10-45" in "full-synchro" mode starting in 40 × 21
    When ridrs restarted
    Then the bicycle handed to the next ride shifts in "manual" mode

  Scenario: A single-speed from the garage does not shift
    Given the garage holds a bicycle with the groupset "single-speed", the chainrings "48" and the cassette "16" in "manual" mode starting in 48 × 16
    And ridrs restarted
    And "test-ui" published "activity.start-requested" through the UI bridge
    When "test-ride" presses "shift-up-right" once
    Then the latest "drivetrain.gear-changed" event shows 48 × 16
