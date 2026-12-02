@ui
Feature: The drivetrain editor rates the gears of its draft
  Beside the settings, over the drivetrain's picture, the drivetrain editor rates the draft's gears
  in four boxes, 2 × 2, without a heading of their own (ADR 0138). Each box has its title, its
  value and a scale with its two ends and a marker; nothing is a score. Its assessment, the basis
  of the value and what the athlete profile lacks are its tooltip. The boxes add nothing to the
  editor's height.

  Climbing is the steepest gradient on which the rider at their FTP keeps 70 rpm in the easiest
  gear, rider and bicycle together; it needs the FTP and the weight of the athlete profile. Top
  speed is the speed of the hardest gear at 90 rpm: gearing, not a speed the rider reaches. Gear
  range is the hardest gear in % of the easiest. Gear steps show the median step between
  the drivetrain's distinct gears, a gear less than 5 % from the last one counting once; the
  shifting mode changes none of the four. Everything follows the draft at once.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-area-me, ui-garage, profile-local" together with a test device plugin "test-device"

  Scenario: The editor rates the draft's gears in four boxes beside its settings
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Garage"
    And I press "Edit the drivetrain"
    Then the gear suitability rates "Climbing, Top speed, Gear range, Gear steps" in this order
    And the gear suitability shows "12.2 %" for "Climbing"
    And the gear suitability shows "51.7 km/h" for "Top speed"
    And the gear suitability shows "455 %" for "Gear range"
    And the gear suitability shows "9.5 %" for "Gear steps"
    And the gear suitability shows its four scales without a heading, beside the settings

  Scenario: The ratings follow the draft at once
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I choose "11-30" as the "Cassette" in the garage
    Then the gear suitability shows "10.6 %" for "Climbing"
    And the gear suitability shows "401 %" for "Gear range"
    And the gear suitability shows "8.7 %" for "Gear steps"
    When I press "Full synchro"
    Then the gear suitability shows "8.7 %" for "Gear steps"

  Scenario: Climbing needs the FTP; the gearing is rated without it
    Given the athlete profile on this device holds a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Garage"
    And I press "Edit the drivetrain"
    Then the gear suitability shows "–" for "Climbing"
    And the gear suitability explains "Add your FTP in Me to rate climbing." for "Climbing"
    And the gear suitability shows "455 %" for "Gear range"

  Scenario: A single-speed has one gear and no steps
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I choose "Single-speed" as the "Make" in the garage
    Then the gear suitability shows "100 %" for "Gear range"
    And the gear suitability shows "–" for "Gear steps"
