@phase-8 @fake-timers
Feature: The virtual freewheel
  A real bicycle freewheels: while the pedals are slower than the bike, the rider's power does
  not drive it. With the option on (ADR 0135) the app owns the virtual speed: the pedal speed is
  the cadence times the gear ratio times the wheel's circumference; while it is below the bike's
  speed by more than the margin the power counts for nothing, the speed comes from gravity,
  rolling and air alone, and the trainer is to get its minimum load. When the pedals catch up the
  power counts again and the real load ramps back in. Off is the behaviour before the option.

  Background:
    Given the ridrs physics plugins together with a test device plugin "test-device" and a probe plugin "test-ui"
    And the plugins "physics-trainer-load, control-virtual-gears, control-freewheel" are loaded as well
    And a test controller "test-ride"

  Scenario: Off, the physics knows no freewheel
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ui" published "activity.start-requested"
    When "test-device" delivers power 200 W and cadence 90 rpm every 0.25 s for 20 seconds
    Then the latest physics state has no freewheel
    And the latest physics state has the wheel power 200 W

  Scenario: On, pedals that keep up drive the bike with the full load
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    # Gear 12 is a ratio of about 2.1: 90 rpm are 6.7 m/s, and 200 W on the flat is 9 m/s: the
    # pedals are 2.3 m/s slower, so not within the margin of 1.5 m/s.
    When "test-device" delivers power 200 W and cadence 130 rpm every 0.25 s for 30 seconds
    Then the latest physics state has the freewheel "engaged" at the load 1

  Scenario: On, slow pedals on a descent do not drive the bike
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    When "test-device" delivers power 200 W and cadence 90 rpm every 0.25 s for 30 seconds
    Then the latest physics state has the freewheel "freewheel" at the load 0
    And the latest physics state has pedals slower than the ride
    And the latest physics state has the wheel power 0 W
    And the trainer load of the latest physics state has the freewheel gradient -0.1

  Scenario: The rider switches during the ride, without anything else
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ui" published "activity.start-requested"
    When "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 20 seconds
    Then the latest physics state has no freewheel
    When "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 5 seconds
    Then the latest physics state has the freewheel "freewheel" at the load 0
    When "test-ride" switches the virtual freewheel "off"
    And "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 5 seconds
    Then the latest physics state has no freewheel
    And the latest physics state has the wheel power 200 W

  Scenario: Switched off during a freewheel, the load comes back over the ramp, not at once
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 20 seconds
    And the latest physics state has the freewheel "freewheel" at the load 0
    When "test-ride" switches the virtual freewheel "off"
    And "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 1.5 seconds
    Then the latest physics state has the freewheel "engaged" at the load 0.5
    When "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 4 seconds
    Then the latest physics state has no freewheel

  Scenario: In ERG the freewheel is inactive: the trainer holds a power, the gear means nothing
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of -8 % when the ride starts
    And the host has started
    And "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 20 seconds
    And the latest physics state has the freewheel "freewheel" at the load 0
    When "test-ride" sets the target power to 180 W
    And "test-device" delivers power 180 W and cadence 60 rpm every 0.25 s for 6 seconds
    Then the latest physics state has no freewheel
    And the latest physics state has the wheel power 180 W
    When "test-ride" leaves ERG
    And "test-device" delivers power 200 W and cadence 60 rpm every 0.25 s for 3 seconds
    Then the latest physics state has the freewheel "freewheel" at the load 0

  Scenario: Without a cadence the option is inactive: the power counts
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    When "test-device" delivers only power 200 W every 0.25 s for 30 seconds
    Then the latest physics state has the freewheel "engaged" at the load 1
    And the latest physics state has the wheel power 200 W

  Scenario: Pedals that catch up take the load back in a ramp
    Given a mock world "test-road" feeds the terrain ahead with a constant gradient of 0 % when the ride starts
    And the host has started
    And "test-ride" reports that the trainer shifts the virtual gears itself
    And "test-ride" switches the virtual freewheel "on"
    And "test-ui" published "activity.start-requested"
    And "test-device" delivers power 200 W and cadence 130 rpm every 0.25 s for 15 seconds
    When "test-device" delivers power 0 W and cadence 0 rpm every 0.25 s for 20 seconds
    Then the latest physics state has the freewheel "freewheel" at the load 0
    When "test-device" delivers power 150 W and cadence 130 rpm every 0.25 s for 1 seconds
    Then the latest physics state has the freewheel "engaged" at the load 0.3
    When "test-device" delivers power 150 W and cadence 130 rpm every 0.25 s for 4 seconds
    Then the latest physics state has the freewheel "engaged" at the load 1
