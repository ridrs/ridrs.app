@phase-5 @fake-timers
Feature: A teleport moves the ride to another distance
  The rider asks for a distance along the route (`activity.teleport-requested`, ADR 0164), for
  example by a click in the route's elevation profile. The simulation goes on from there at the
  next step, with the speed the ride had: no distance is covered in between. It is a rider input,
  so a replay moves the ride at the same time to the same place.

  Background:
    Given the ridrs physics plugins together with a test device plugin "test-device" and a probe plugin "test-ui"
    And the host has started
    And "test-ui" published "activity.start-requested"
    And "test-device" delivered only power 200 W every 0.25 s for 5 seconds

  Scenario: The ride goes on from the distance asked for
    When "test-ui" publishes "activity.teleport-requested" with the payload '{"distance":1000}'
    And 0.25 s pass
    Then the latest "physics.state" event is step 525 at "+5250 ms" with a speed of 16.70 km/h and a distance of 1001.15 m

  Scenario: A teleport back moves the ride back
    When "test-ui" publishes "activity.teleport-requested" with the payload '{"distance":1000}'
    And 0.25 s pass
    And "test-ui" publishes "activity.teleport-requested" with the payload '{"distance":200}'
    And 0.25 s pass
    Then the latest "physics.state" event is step 550 at "+5500 ms" with a speed of 17.07 km/h and a distance of 201.17 m

  Scenario: A teleport in a pause moves the standing ride
    Given "test-ui" published "activity.pause-requested"
    And 10 s pass
    When "test-ui" publishes "activity.teleport-requested" with the payload '{"distance":500}'
    And "test-ui" publishes "activity.resume-requested"
    And 0.25 s pass
    Then the latest "physics.state" event is step 525 at "+15250 ms" with a speed of 16.24 km/h and a distance of 501.13 m

  Scenario: A negative distance is no teleport
    When "test-ui" publishes "activity.teleport-requested" with the payload '{"distance":-5}'
    Then the publication is rejected with an "invalid-event-payload" error
