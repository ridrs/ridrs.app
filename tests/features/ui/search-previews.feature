@ui
Feature: Plain catalogue search fields and compact intensity charts in page search
  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-area-ride, ui-area-training, library-ridrs, ui-workout-chart, profile-local" together with a test device plugin "test-device"
    And the memory storage is used

  Scenario: Switching catalogues keeps a plain search field with its own label
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the plain search field reads "Route or country"
    When I press "Training"
    Then the plain search field reads "Workout, goal, folder"
    When I press "Filters"
    And I press "Reset"
    Then the plain search field reads "Workout, goal, folder"

  Scenario: Relative efforts have a colourful compact search preview without a personal FTP
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the "training" screen is shown
    When I type "VO2max 4x4" into "Search"
    Then the search result "VO2max 4×4" has a compact preview with easy and hard efforts
    And the search result "VO2max 4×4" reads "53 min"

  Scenario: A configured rider sees the compact preview alongside the workout facts
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the "training" screen is shown
    When I type "VO2max 4x4" into "Search"
    Then the search result "VO2max 4×4" has a compact preview with easy and hard efforts
    And the search result "VO2max 4×4" reads "TSS"
