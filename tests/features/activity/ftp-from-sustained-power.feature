@fake-timers
Feature: A new FTP from the best sustained power of any ride
  Every ride, with or without a workout, tells its FTP from the best mean power over a window
  (ADR 0172): FTP = mean × (window / 1 h) ^ 0.0467, so 0.95 × the best 20 minutes and 0.968 × the
  best 30 minutes. The window is ridrs' setting, 20 or 30 minutes, 20 by default; when the chosen
  athlete profile brings one (intervals.icu's `ftp_est_min_secs`) between 10 and 60 minutes, that
  one applies. The window is taken when the ride starts. A result above the ride's FTP is a new
  FTP.

  Background:
    Given the ridrs plugins "activity-session, metric-power, ftp-detection, ui-settings, profile-local" together with a test device plugin "test-device"
    And the test data source plugin is installed
    And the memory storage is used
    And the athlete profile on this device holds an FTP of 245 W and a weight of 70 kg

  Scenario: The best 20 minutes of a free ride give a new FTP
    Given the host has started
    And the rider starts a ride without a workout
    When "test-device" delivers only power 276 W every 1 s for 1210 seconds
    Then the FTP test's window is 1200 s from "ridrs"
    And the FTP test has a sustained power of 276 W and an FTP of 262 W
    And the FTP test has the new FTP 262 W by "sustained" from 276 W

  Scenario: Shorter than the window gives no FTP
    Given the host has started
    And the rider starts a ride without a workout
    When "test-device" delivers only power 300 W every 1 s for 1100 seconds
    Then the FTP test has no sustained power
    And the FTP test has no new FTP

  Scenario: The rider chooses 30 minutes
    Given the host has started
    And the rider chooses an FTP window of 30 minutes
    And the rider starts a ride without a workout
    When "test-device" delivers only power 270 W every 1 s for 1810 seconds
    Then the FTP test's window is 1800 s from "ridrs"
    And the FTP test has a sustained power of 270 W and an FTP of 261 W
    And the ridrs FTP window is kept as 30 minutes

  Scenario: The window of the chosen profile's provider applies
    Given the test data source offers an FTP window of 1800 s
    And the rider chose the athlete profile of "fixture-cloud"
    And the host has started
    And the rider starts a ride without a workout
    When "test-device" delivers only power 270 W every 1 s for 10 seconds
    Then the FTP test's window is 1800 s from "provider"
    And the FTP detection says the provider's window is 1800 s and 1800 s from "provider" applies

  Scenario: A provider's window shorter than 10 minutes is not an FTP test
    Given the test data source offers an FTP window of 300 s
    And the rider chose the athlete profile of "fixture-cloud"
    And the host has started
    And the rider starts a ride without a workout
    When "test-device" delivers only power 270 W every 1 s for 10 seconds
    Then the FTP test's window is 1200 s from "ridrs"
