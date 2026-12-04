@phase-8 @fake-timers
Feature: The virtual freewheel tells the trainer
  While the pedals are slower than the virtual bike, the trainer gets its lightest load; when
  they catch up, the real load comes back in a ramp (ADR 0135). It works with ridrs shifting over
  FTMS and with the trainer shifting itself over the Zwift protocol (the incline goes down, the
  gear ratio stays the real one). Transitions go out at once, like a shift.

  Background:
    Given a simulated BLE environment with an FTMS trainer "SIM KICKR" that supports simulation and target power and offers the Zwift service
    And the ridrs physics plugins together with a probe plugin "test-ui"
    And the plugins "device-ftms-trainer, physics-trainer-load, control-virtual-gears, control-freewheel, metric-trainer-speed, control-erg" are loaded as well
    And the simulated BLE central and a test controller "test-ride"

  Scenario: Off, a descent keeps the gear's load
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    When "test-ui" publishes "activity.start-requested"
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 20 seconds
    Then the latest "trainer.command" is a simulation with a gradient above -0.099

  Scenario: With ridrs shifting the option does nothing: the gear's load goes out
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ride" switches the virtual freewheel "on"
    When "test-ui" publishes "activity.start-requested"
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 20 seconds
    Then the latest physics state has no freewheel
    And the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear

  Scenario: The load comes back in a ramp when the pedals catch up, with the trainer shifting
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And 2 s pass
    And the trainer "SIM KICKR" sends 200 W at 130 rpm every 0.25 s for 15 seconds
    When the trainer "SIM KICKR" sends 0 W at 0 rpm every 0.25 s for 20 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient -0.1
    When the trainer "SIM KICKR" sends 150 W at 130 rpm every 0.25 s for 1 seconds
    Then the latest physics state has the freewheel "engaged" at the load 0.3
    When the trainer "SIM KICKR" sends 150 W at 130 rpm every 0.25 s for 5 seconds
    Then the latest physics state has the freewheel "engaged" at the load 1

  Scenario: With the trainer shifting, the incline goes down and the gear stays
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    When "test-ui" publishes "activity.start-requested"
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 20 seconds
    Then the latest "trainer.command" is a Zwift simulation with the gradient -0.1
    And the Zwift service holds the gear ratio of the virtual gear and the mass of the trainer load
    And the trainer received no FTMS simulation command

  Scenario: The speed of the trainer's wheel is not followed with the option on
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    When the Zwift service of the trainer sends riding data with the raw speed 3600 every 0.5 s for 6 seconds
    Then the virtual speed is 0 m/s

  # Since ADR 0149 the trainer's wheel is not followed with the option off either: switching it
  # neither jumps the speed nor pulls it onto the wheel's.
  Scenario: The virtual speed stays continuous when the option is switched on and off with the trainer shifting
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    When the trainer "SIM KICKR" sends 150 W at 85 rpm and its Zwift service a wheel speed of 36 km/h every 0.5 s for 6 seconds
    And the continuity of the virtual speed is watched from here
    And "test-ride" switches the virtual freewheel "on"
    And the trainer "SIM KICKR" sends 150 W at 85 rpm and its Zwift service a wheel speed of 36 km/h every 0.5 s for 6 seconds
    And "test-ride" switches the virtual freewheel "off"
    And the trainer "SIM KICKR" sends 150 W at 85 rpm and its Zwift service a wheel speed of 36 km/h every 0.5 s for 6 seconds
    Then the virtual speed never changed by more than 0.1 m/s in one step
    And the virtual speed is not the trainer speed of 10 m/s

  Scenario: Chosen trainer shifting without a Zwift service, the freewheel is inactive and ridrs shifts as always
    Given the trainer "SIM KICKR" has no Zwift service
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    When "test-ui" publishes "activity.start-requested"
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 20 seconds
    Then the latest "trainer.control-changed" event has the shifting chosen "trainer", active "app" and Zwift "not-offered"
    And the latest physics state has no freewheel
    And the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear

  Scenario: Losing the trainer's own shifting mid-ride switches the freewheel off without a jump of the load or the speed
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And the Zwift service of the trainer sends riding data with the raw speed 3600 every 0.5 s for 6 seconds
    When the continuity of the virtual speed is watched from here
    And "test-ride" chooses "app" to shift the virtual gears
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 6 seconds
    Then the latest physics state has no freewheel
    And the virtual speed never changed by more than 0.1 m/s in one step

  Scenario: The trainer's own shifting becoming ready switches the freewheel on
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 3 seconds
    Then the latest physics state has no freewheel
    When "test-ride" chooses "trainer" to shift the virtual gears
    And the trainer "SIM KICKR" sends 200 W at 90 rpm every 0.25 s for 3 seconds
    Then the latest "trainer.control-changed" event has the shifting chosen "trainer", active "trainer" and Zwift "ready"
    And the latest physics state has the freewheel "engaged" at the load 1
