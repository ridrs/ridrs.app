@phase-8 @fake-timers
Feature: The inertia compensation on a descent
  A trainer's flywheel has less inertia at the crank than the virtual bike has in a hard gear, so
  on a descent the legs spin it up faster than they would the bike (ADR 0136). With the option on
  and the trainer shifting itself, ridrs adds, while the virtual bike accelerates down a descent,
  the load the missing inertia would have given; never less than the road's load, fading out
  towards the flat, never uphill, not for a moment after a shift, not with ridrs shifting (where it
  does nothing), and only with the virtual freewheel on, and not at all with the option off (the default).

  Background:
    Given a simulated BLE environment with an FTMS trainer "SIM KICKR" that supports simulation and target power and offers the Zwift service
    And the ridrs physics plugins together with a probe plugin "test-ui"
    And the plugins "device-ftms-trainer, physics-trainer-load, control-virtual-gears, control-freewheel, metric-trainer-speed, control-erg" are loaded as well
    And the simulated BLE central and a test controller "test-ride"

  Scenario: Off, a descent gets the road's load in the trainer's own gear, whatever the acceleration
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    When "test-ride" presses "shift-up-right" 10 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 12 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, the trainer shifting and the freewheel on, the load is higher while the bike accelerates down the descent
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    And "test-ride" switches the inertia compensation "on"
    And "test-ui" published "activity.start-requested"
    When "test-ride" presses "shift-up-right" 10 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 12 seconds
    Then the latest "trainer.command" is a Zwift simulation above the gradient of the trainer load

  Scenario: On, a shift is not counted as an acceleration for a moment
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    And "test-ride" switches the inertia compensation "on"
    And "test-ui" published "activity.start-requested"
    And "test-ride" presses "shift-up-right" 10 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 12 seconds
    When "test-ride" presses "shift-up-right" 1 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 1 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On without the virtual freewheel the option adds nothing
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the inertia compensation "on"
    And "test-ui" published "activity.start-requested"
    When "test-ride" presses "shift-up-right" 10 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 12 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, a climb gets the road's load and nothing more
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    And "test-ride" switches the inertia compensation "on"
    And "test-ui" published "activity.start-requested"
    When "test-ride" presses "shift-up-right" 10 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 12 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, with ridrs shifting the option does nothing
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -5 % when the ride starts
    And the host has started
    And "test-ride" switches the inertia compensation "on"
    And "test-ui" published "activity.start-requested"
    When "test-ride" presses "shift-up-right" 10 times
    And the trainer "SIM KICKR" sends 300 W at 90 rpm every 0.25 s for 12 seconds
    Then the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear
