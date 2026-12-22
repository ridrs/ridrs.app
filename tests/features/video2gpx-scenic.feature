Feature: Transfer the full Video2GPX track to Scenic
  Scenario: Import a long ride at ten points per second
    Given a Video2GPX result with a two-hour 10 Hz camera track
    When I export the checked ride for Scenic
    Then Scenic accepts every tenth of a second and its height
    And the gap check still counts seconds
