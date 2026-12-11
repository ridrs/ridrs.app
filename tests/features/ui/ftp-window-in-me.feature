@ui
Feature: The rider chooses how long a ride's best power must be for a new FTP
  In the profile editor, "New FTP from a ride" offers 20 and 30 minutes (ADR 0172), 20 by
  default. The choice takes effect at once, like a setting, and is kept. When the chosen profile's
  source brings its own window between 10 and 60 minutes (intervals.icu's FTP estimate), the page
  says that it applies.

  Background:
    Given the ridrs plugins "activity-session, ftp-detection, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, profile-local" together with a test device plugin "test-device"
    And the test data source plugin is installed

  Scenario: 20 minutes by default, 30 when the rider chooses it
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    And I press "Edit profile"
    Then the FTP window "20 min" is chosen
    When I press "30 min"
    Then the FTP window "30 min" is chosen
    And the ridrs FTP window is kept as 30 minutes

  Scenario: The source's window applies and the page says so
    Given the test data source offers an FTP window of 1800 s
    And the rider chose the athlete profile of "fixture-cloud"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    And I press "Edit profile"
    Then the page says "Fixture cloud sets 30 min; it applies while it is your profile's source."
