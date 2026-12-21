@fake-timers
Feature: Riding a Scenic video on a continuous road
  Scenario: A downloaded road has its own video clock
    Then the downloaded clock keeps a confirmed short gap and rejects mixed revisions

  Scenario: Only the remaining road is skipped
    Then skipping on a two kilometre route credits only the ridden distance

  Scenario Outline: A saved video ride through a gap
    Given the ridrs physics plugins, "recording-session" and "export-fit" together with a test device plugin "test-device", a probe plugin "test-ui" and the memory storage
    And the road sensor and ride summary run with that host
    And the host has started
    When I ride across the Scenic cut with option "<action>"
    Then the FIT file is valid according to the official FIT SDK
    And the recorded road and exported FIT agree for "<action>"
    When the recording is exported with "ridrs-headless recording export-fit"
    Then the CLI's FIT file is byte-identical to the automatic one

    Examples:
      | action |
      | ride   |
      | skip   |
      | pause  |

  Scenario Outline: Continuing with a pinned road before, inside and after a gap
    Given the ridrs physics plugins, "recording-session" and "export-fit" together with a test device plugin "test-device", a probe plugin "test-ui" and the memory storage
    And the road sensor and ride summary run with that host
    And the host has started
    And a recorded road ride is "<place>" the missing footage
    And the machine lost power
    And 60 s pass
    And ridrs started again
    When the rider continues the interrupted ride
    Then its pinned road position is "<place>" the missing footage
    When "test-ui" publishes "activity.resume-requested" through the UI bridge
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    And "test-ui" publishes "activity.finish-requested" through the UI bridge
    Then the FIT file is valid according to the official FIT SDK
    When the recording is replayed
    Then the replay is identical

    Examples:
      | place |
      | before |
      | inside |
      | after skipping |
      | after riding |
