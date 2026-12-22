@fake-timers @fit-save
Feature: Saving a ride during a slow FIT export
  Background:
    Given the ridrs physics plugins, "recording-session" and "export-fit" together with a test device plugin "test-device", a probe plugin "test-ui" and the memory storage
    And the host has started

  Scenario: A late first write follows the renamed ride
    Given the next FIT write waits for the rider
    And a ride from "+0 ms" to "+10 s" with power 200 W every 0.25 s and heart rate 150 bpm every 1 s was recorded
    When the FIT write is waiting
    And I request the FIT file for upload
    And I rename the saved recording to "Morning Spin"
    And I release the FIT write
    Then the only FIT file and its published path match the renamed recording
    And the upload request received that export without a duplicate write

  Scenario: Deleting during the FIT rename also removes the late copy
    Given a ride from "+0 ms" to "+10 s" with power 200 W every 0.25 s and heart rate 150 bpm every 1 s was recorded
    And the FIT file is valid according to the official FIT SDK
    And the next FIT write waits for the rider
    When I rename the saved recording to "Morning Spin"
    And the FIT write is waiting
    And I delete the saved recording
    And I release the FIT write
    Then no FIT file or published FIT path remains
