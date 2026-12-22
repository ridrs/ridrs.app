@fake-timers @trainer-write-stall
Feature: A trainer that stops taking writes
  A command to a trainer is a state, not a message: only the newest gear, gradient or target power
  matters. While a write to the trainer has not gone through, the link keeps only the newest
  command of each kind waiting behind it, and a write that hangs for 5 seconds drops the
  connection and connects again, as the rider would by hand (ADR 0184).

  # The ride of 2026-12-13 (Amalfi): after ten quick shifts on a climb macOS stopped sending the
  # writes without response to a KICKR CORE. Every write then waited 10 s for its timeout, 250
  # commands piled up behind it, and for 3.5 minutes neither shifting nor ERG reached the trainer
  # until the rider reconnected it.

  Background:
    Given a simulated BLE environment with an FTMS trainer "SIM KICKR" that supports simulation and target power
    And the ridrs physics plugins together with a probe plugin "test-ui"
    And the plugins "device-ftms-trainer, physics-trainer-load, control-virtual-gears, control-erg" are loaded as well
    And the simulated BLE central and a test controller "test-ride"
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ui" published "activity.start-requested"
    And "test-ui" set the target power to 150 W

  Scenario: Only the newest command waits behind a write that hangs
    Given the trainer "SIM KICKR" holds every write from now on
    When "test-ui" sets the target power to 160 W
    And 1 s passes
    And "test-ui" sets the target power to 170 W
    And 1 s passes
    And "test-ui" sets the target power to 180 W
    And 1 s passes
    And "test-ui" sets the target power to 200 W
    And 1 s passes
    And the trainer "SIM KICKR" lets the held writes through
    Then the trainer received the writes "05 a0 00, 05 c8 00" with response on "2ad9" since it held them

  Scenario: Leaving ERG behind a write that hangs ends in simulation
    Given the trainer "SIM KICKR" holds every write from now on
    When "test-ui" sets the target power to 160 W
    And 1 s passes
    And "test-ui" sets the target power to 170 W
    And 1 s passes
    And "test-ui" leaves ERG
    And 0.5 s pass
    And the trainer "SIM KICKR" lets the held writes through
    Then the last write the trainer received since it held them is a simulation command
    And the trainer received no write "05 aa 00" since it held them

  Scenario: A write that hangs connects the trainer again
    Given the trainer "SIM KICKR" holds every write from now on
    When "test-ui" sets the target power to 200 W
    And 4 s pass
    Then the connection state of "SIM KICKR" is "connected"
    When 3 s pass
    Then the connection states of "SIM KICKR" were "searching, connecting, connected, reconnecting, connected"
    And the latest "trainer.control-changed" event has the control "granted"
    And the trainer received the write "05 c8 00" with response on "2ad9" since it held them

  Scenario: The writes of a dropped connection are not sent on the new one
    Given the trainer "SIM KICKR" holds every write from now on
    When "test-ui" sets the target power to 160 W
    And 1 s passes
    And "test-ui" sets the target power to 170 W
    And 6 s pass
    Then the trainer received no write "05 a0 00" since it held them
    And the trainer received the write "05 aa 00" with response on "2ad9" since it held them
    And a "device.raw-write-failed" event was published once

  @connections5
  Scenario: A late rejection from the lost link cannot report a failure on the next link
    Given the trainer "SIM KICKR" holds every write from now on
    When "test-ui" sets the target power to 200 W
    And 1 s passes
    And the trainer "SIM KICKR" drops the connection and refuses new connections
    And the trainer "SIM KICKR" accepts connections again
    And 3 s pass
    Then the connection state of "SIM KICKR" is "connected"
    And no write failure from the closed trainer link reached the ride
