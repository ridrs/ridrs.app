@ui @training
Feature: The settings keep one size, with a menu on the left and the data in one matrix
  The settings dialog keeps one fixed size on every tab, so it never jumps (ADR 0150). Its tabs are
  a menu on the left, About at its foot. Data & connections is one matrix: this device and every
  service as columns, each service headed by its own account card; what is read and what is sent
  as rows. A source is a radio, a library or an upload a switch; this device's switches are on and
  disabled, as its library and its rides are always kept.

  Here intervals.icu, the browser and the secret store are simulated; "Fixture log" is a second
  upload service without a card of its own.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-training, library-ridrs, profile-local, planner-intervals-icu, ui-training-plan, ui-next-ride" together with the simulated intervals.icu
    And a test device plugin "test-device"
    And the second upload target plugin is installed
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And intervals.icu has the library:
      | folder | name            | type | duration | load |
      | Base   | Sweet Spot 3x12 | Ride | 1h15m    | 78   |
      | -      | Tempo 40        | Ride | 40m      | 60   |
    And the local time is "2026-11-04 08:00"
    And the secret store holds a token for intervals.icu
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The tabs are a menu on the left and every tab asks for the same fixed size
    When I press "Settings"
    Then the settings show the menu "General, Data & connections, Controller" on the left
    And the settings ask for the fixed dialog size
    And the menu of the settings ends with the section "About"
    When I open the tab "Data & connections"
    Then the settings ask for the fixed dialog size
    When I open the tab "Controller"
    Then the settings ask for the fixed dialog size
    When I press "Licenses & credits"
    Then the settings ask for the fixed dialog size

  Scenario: Data & connections lays out this device and every service as columns
    When I open Data & connections in the settings
    Then the data matrix has the columns "This device, Fixture log, intervals.icu"
    And the column "intervals.icu" is headed by its account card
    And the column "Fixture log" is headed by "Fixture log"
    And the data matrix has the rows "Athlete profile, Planned workouts, Workout library, Finished rides"
    And the row "Athlete profile" offers "ridrs (this device), intervals.icu"
    And the row "Athlete profile" has "intervals.icu" chosen
    And the row "Planned workouts" offers "ridrs (this device), intervals.icu"

  Scenario: This device always keeps its library and its rides: its switches are on and disabled
    When I open Data & connections in the settings
    Then the row "Workout library" has the switches "ridrs (this device), intervals.icu" on
    And the switch "ridrs (this device)" of the row "Workout library" is disabled
    And the row "Finished rides" has the switches "ridrs (this device), Fixture log, intervals.icu" on
    And the switch "ridrs (this device)" of the row "Finished rides" is disabled
    And the row "Finished rides" says "Always saved"

  Scenario: A library switched off leaves the Training area, is not read, and stays off after a restart
    When I open Data & connections in the settings
    And I switch "intervals.icu" off in the row "Workout library"
    Then the row "Workout library" has the switches "ridrs (this device)" on
    When I press Back
    And I press "Training"
    Then the library lists no workouts of "intervals.icu"
    And intervals.icu received 0 requests "GET /api/v1/athlete/0/workouts"
    When ridrs restarted
    And I reload the UI
    And I open Data & connections in the settings
    Then the row "Workout library" has the switches "ridrs (this device)" on
    When I switch "intervals.icu" on in the row "Workout library"
    And I press Back
    And I press "Training"
    Then the library lists the workout "Tempo 40" of "intervals.icu"

  Scenario: An upload switched off in the matrix stays off
    When I open Data & connections in the settings
    And I switch "Fixture log" off in the row "Finished rides"
    Then the row "Finished rides" has the switches "ridrs (this device), intervals.icu" on
    When ridrs restarted
    And I reload the UI
    And I open Data & connections in the settings
    Then the row "Finished rides" has the switches "ridrs (this device), intervals.icu" on

  Scenario: The matrix is used with the keyboard alone
    When I move the focus to "Settings"
    And I press Enter
    And I move the focus to "Data & connections"
    And I press Enter
    And I move the focus to "Planned workouts: ridrs (this device)"
    And I press Enter
    Then the row "Planned workouts" has "ridrs (this device)" chosen
    When I move the focus to "Workout library: intervals.icu"
    And I press Enter
    Then the row "Workout library" has the switches "ridrs (this device)" on

  Scenario: General groups the choices and describes the active shifting mode
    When I press "Settings"
    Then the settings region "Basics" contains the choice "Language"
    And the settings region "Trainer" contains the choice "Virtual gears"
    And the choice "Virtual gears" is described by its shifting status

  Scenario: Expanded preferences form a named section
    When I press "Settings"
    And I press "Advanced"
    Then the settings region "Advanced" contains the choice "Power smoothing"
