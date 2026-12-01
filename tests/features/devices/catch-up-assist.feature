@phase-8 @fake-timers
Feature: The catch-up assist after an upshift
  A trainer that shifts itself (ADR 0134) lets the virtual bike roll on while the pedals are slower
  than it, and loads the legs again only once they have caught up. After an upshift at speed that
  can take many seconds (ADR 0137). With the option on, ridrs sends the trainer more incline for a
  moment after an upshift while the pedals are behind the bike, so that the virtual bike slows
  sooner and the load comes back sooner: in proportion to the gap, ending when the pedals have
  caught up, when the rider stops pedalling, with a downshift, or after a few seconds. Only with
  the trainer shifting itself and the virtual freewheel off, and not at all with the option off
  (the default).

  Background:
    Given a simulated BLE environment with an FTMS trainer "SIM KICKR" that supports simulation and target power and offers the Zwift service
    And the ridrs physics plugins together with a probe plugin "test-ui"
    And the plugins "device-ftms-trainer, physics-trainer-load, control-virtual-gears, control-freewheel, metric-trainer-speed, control-erg" are loaded as well
    And the simulated BLE central and a test controller "test-ride"
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of -6 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears

  Scenario: Off, an upshift with the pedals behind the bike gets the road's load
    Given "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    When "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, an upshift with the pedals behind the bike gets more incline at once
    Given "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    When "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    Then the latest "trainer.command" is a Zwift simulation above the gradient of the trainer load
    And no Zwift simulation since the shift was more than 4 % above the gradient of the trainer load

  Scenario: On, without an upshift the pedals behind the bike get the road's load
    Given "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    When the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 16 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, the assist ends once the pedals have caught up
    Given "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    And "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    When the trainer "SIM KICKR" sends 300 W at 250 rpm every 0.25 s for 2 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, the assist ends when the rider stops pedalling, so that a coast is not braked
    Given "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    And "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    When the trainer "SIM KICKR" sends 0 W at 0 rpm every 0.25 s for 2 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, the assist ends with a downshift
    Given "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    And "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    When "test-ride" presses "shift-down-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, the assist ends after 6 seconds even with the pedals still behind
    Given "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    When "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 7 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load

  Scenario: On, with the virtual freewheel on the option adds nothing
    Given "test-ride" switches the catch-up assist "on"
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    When "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient the virtual freewheel asks for

  Scenario: On, with ridrs shifting the option does nothing
    Given "test-ride" chooses "app" to shift the virtual gears
    And "test-ride" switches the catch-up assist "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 15 seconds
    When "test-ride" presses "shift-up-right" once
    And the trainer "SIM KICKR" sends 150 W at 60 rpm every 0.25 s for 1 seconds
    Then the latest "trainer.command" is a simulation
    And no Zwift simulation was sent during the ride
