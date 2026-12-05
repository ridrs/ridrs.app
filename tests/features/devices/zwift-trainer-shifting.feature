@phase-8 @fake-timers @zwift-shifting
Feature: The trainer shifts the virtual gears itself over the Zwift protocol
  A trainer with the Zwift service (Zwift Hub, KICKR CORE 2, KICKR CORE with new firmware) can be
  told the plain road and the gear ratio, and applies the gear itself (ADR 0134). The rider
  chooses who shifts, ridrs over FTMS (the default) or the trainer, between rides and during a
  ride. A trainer without the Zwift service, or one that does not answer the "RideOn" handshake,
  leaves ridrs shifting, and the control says so. The speed of the ride always comes from the
  rider's power and the road (ADR 0149): the trainer's wheel speed is read and shown, but not
  followed, in simulation as in ERG, where the trainer's wheel knows nothing of the road.

  Background:
    Given a simulated BLE environment with an FTMS trainer "SIM KICKR" that supports simulation and target power and offers the Zwift service
    And the ridrs physics plugins together with a probe plugin "test-ui"
    And the plugins "device-ftms-trainer, physics-trainer-load, control-virtual-gears, metric-trainer-speed, control-erg" are loaded as well
    And the simulated BLE central and a test controller "test-ride"

  Scenario: Without the choice nothing is written to the Zwift service
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    When "test-ui" publishes "activity.start-requested"
    And 2 s pass
    Then the Zwift service received no write
    And the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear
    And the latest "trainer.control-changed" event has no shifting status

  Scenario: The choice starts the handshake
    Given the host has started
    When "test-ride" chooses "trainer" to shift the virtual gears
    Then the Zwift service received the "RideOn" bytes "52 69 64 65 4f 6e"
    And the latest "trainer.control-changed" event has the shifting chosen "trainer", active "trainer" and Zwift "ready"

  Scenario: The road goes without the gear, the gear as a ratio
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    When "test-ui" publishes "activity.start-requested"
    And 2 s pass
    Then the Zwift service holds the simulation incline 5 %, Crr 0.004 and CWa 0.392 kg/m
    And the Zwift service holds the gear ratio of the virtual gear and the mass of the trainer load
    And the trainer received no FTMS simulation command
    And the latest "trainer.control-changed" event has the mode "zwift-simulation" and the shifting active "trainer"

  Scenario: A shift is sent as a ratio at once
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    And 2 s pass
    When "test-ride" presses "shift-up-right" once
    Then the Zwift service holds the gear ratio of the virtual gear and the mass of the trainer load

  Scenario: The speed of the ride comes from the power, not from the trainer's wheel
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    When the trainer "SIM KICKR" sends 150 W at 85 rpm and its Zwift service a wheel speed of 36 km/h every 0.5 s for 30 seconds
    Then the latest "trainer.zwift-data" event is "riding-data" with the wheel speed 10 m/s read as "km/h"
    And the virtual speed is below 5 m/s

  # The ride of 2026-12-03: in ERG a Zwift Hub reported 9.6 m/s for 40 minutes, climbs included,
  # and the ride followed it at 34.6 km/h up 8 % at 165 W.
  Scenario: In ERG the speed of the ride comes from the power, not from the trainer's wheel
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 8 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    And "test-ui" set the target power to 165 W
    When the trainer "SIM KICKR" sends 165 W at 90 rpm and its Zwift service a wheel speed of 34.56 km/h every 0.5 s for 30 seconds
    Then the latest "trainer.control-changed" event has the mode "erg"
    And the latest "trainer.zwift-data" event is "riding-data" with the wheel speed 9.6 m/s read as "km/h"
    And the virtual speed is below 4 m/s

  # Field 3 of the riding data has no known unit (ADR 0134): it is read by what fits the cadence
  # and the gear; a value that fits nothing, or 0 while pedalling, is not trusted.
  Scenario: A speed of 0 while pedalling is not trusted, the ride integrates the power
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    When the Zwift service of the trainer sends riding data with the raw speed 0 every 0.5 s for 6 seconds
    Then the latest "trainer.zwift-data" event did not trust the speed: "0 while pedalling"
    And the trainer speed metric is unavailable

  Scenario: A speed that fits no unit is not trusted
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    And "test-ui" published "activity.start-requested"
    When the Zwift service of the trainer sends riding data with the raw speed 20000 every 0.5 s for 6 seconds
    Then the latest "trainer.zwift-data" event did not trust the speed: "fits no unit"
    And the trainer speed metric is unavailable

  Scenario: A trainer without the Zwift service leaves ridrs shifting
    Given the trainer "SIM KICKR" has no Zwift service
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    When "test-ui" publishes "activity.start-requested"
    And 2 s pass
    Then the latest "trainer.control-changed" event has the shifting chosen "trainer", active "app" and Zwift "not-offered"
    And the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear

  Scenario: A trainer that does not answer leaves ridrs shifting, after both handshakes
    Given the Zwift service of the trainer "SIM KICKR" answers "RideOn" "none"
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    When "test-ui" publishes "activity.start-requested"
    And 5 s pass
    Then the Zwift service received the "RideOn" bytes "52 69 64 65 4f 6e"
    And the Zwift service received the "RideOn" bytes "52 69 64 65 4f 6e 02 00"
    And the latest "trainer.control-changed" event has the shifting chosen "trainer", active "app" and Zwift "no-answer"
    And the trainer received an FTMS simulation command

  # Zwift's own gear ratios run from 0.75 to 5.49; what a trainer does with others is not known. The
  # whole drivetrain of the ride decides, so that no single shift changes who shifts.
  Scenario: A drivetrain with gears beyond Zwift's ratios leaves ridrs shifting for the ride
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And a bicycle with the drivetrain "SRAM Eagle AXS 1 × 12, 30 / 10-52" in "manual" mode starting in 30 × 21 was handed to the next ride
    And "test-ride" chooses "trainer" to shift the virtual gears
    When "test-ui" publishes "activity.start-requested"
    And 2 s pass
    Then the latest "trainer.control-changed" event has the shifting chosen "trainer", active "app" and Zwift "gears-out-of-range"
    And the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear
    And the trainer received an FTMS simulation command

  Scenario: A drivetrain within Zwift's ratios is shifted by the trainer
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And a bicycle with the drivetrain "Shimano Di2 2 × 12, 50-34 / 11-34" in "manual" mode starting in 34 × 17 was handed to the next ride
    And "test-ride" chooses "trainer" to shift the virtual gears
    When "test-ui" publishes "activity.start-requested"
    And 2 s pass
    Then the latest "trainer.control-changed" event has the shifting chosen "trainer", active "trainer" and Zwift "ready"
    And the Zwift service holds the gear ratio of the virtual gear and the mass of the trainer load

  Scenario: A trainer that wants the Zwift app's 8 bytes gets them
    Given the Zwift service of the trainer "SIM KICKR" answers "RideOn" "versioned"
    And the host has started
    When "test-ride" chooses "trainer" to shift the virtual gears
    And 3 s pass
    Then the latest "trainer.control-changed" event has the shifting chosen "trainer", active "trainer" and Zwift "ready"

  Scenario: The rider switches during a ride, without a reconnect
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 5 % when the ride starts
    And the host has started
    And "test-ui" published "activity.start-requested"
    And 2 s pass
    When "test-ride" chooses "trainer" to shift the virtual gears
    And 2 s pass
    Then the latest "trainer.command" is a Zwift simulation with the gradient 0.05
    And the Zwift service received 1 "RideOn" writes
    When "test-ride" chooses "app" to shift the virtual gears
    And 1 s pass
    Then the Zwift service holds the gear ratio 0
    And the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear
    And the trainer received 1 connection attempt

  Scenario: A halted workout releases the trainer's brake over the Zwift protocol too
    Given the plugins "metric-cadence, workout-player" are loaded as well
    And the workout "Cool" for the workout player:
      | duration | target |
      | 2 min    | 130 W  |
    And a mock world "test-road" feeds the terrain ahead with a constant gradient of 8 % when the ride starts
    And the host has started
    And "test-ride" chooses "trainer" to shift the virtual gears
    When the rider starts a ride with the workout "Cool"
    And the trainer "SIM KICKR" sends 130 W and 85 rpm every 1 s for 10 seconds
    Then the latest "trainer.command" is a target power of 130 W
    When the trainer "SIM KICKR" sends 0 W and 0 rpm every 1 s for 4 seconds
    Then the Zwift service holds the simulation incline 0 %, Crr 0 and CWa 0 kg/m
    And the trainer received no FTMS simulation command
    When the rider asks ERG for "leave"
    And 1 s pass
    Then the Zwift service holds the simulation incline 8 %, Crr 0.004 and CWa 0.392 kg/m
