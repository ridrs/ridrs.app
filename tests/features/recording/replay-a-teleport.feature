@phase-9 @fake-timers
Feature: A ride with a teleport replays identically
  A teleport is a rider input (ADR 0164): the replay injects it at its time and the simulation
  goes on from the same distance as it did live.

  Scenario: Replaying a ride with a teleport gives identical results
    Given a simulated BLE environment with the Phase 2 trainer script "SIM KICKR" and a heart-rate band "SIM HRM"
    And the ridrs physics plugins, the device plugins, the metric plugins and "recording-session" together with a probe plugin "test-ui" and the memory storage
    And the host has started
    And 70 s pass
    And "test-ui" published "activity.start-requested" through the UI bridge
    And 10 s pass
    And "test-ui" published "activity.teleport-requested" with '{"distance":800}' through the UI bridge
    And 10 s pass
    And "test-ui" published "activity.finish-requested" through the UI bridge
    When the recording is replayed
    Then the replay is identical
