@ui
Feature: The garage
  The garage is a global action of the top bar, next to the profile (Me), and opens in a dialog over
  the page that is shown (ADR 0071); Me keeps the athlete profile apart from it.
  In the garage the rider sets the name, the weight and the shifting mode of the Di2; every
  change is kept at once, without a Save, and handed to the next ride (ADR 0060). A ride starts in the
  gear the last one ended in, so the garage sets no start gear (ADR 0126). The garage works, so it carries no "Preview" label. In a ride the gear
  widget shows the gear large as its positions, front × rear, from 1×1 to 2×12, with the chainring
  and the sprocket below it, and the arrows shift the one that has the focus.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-hud, ui-widget-virtual-gear, ui-widget-erg-dispatch, control-virtual-gears, ui-area-me, ui-garage" together with a test device plugin "test-device"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The top bar offers the garage next to the profile, and the menu offers neither
    Then the top bar offers "Garage, Profile" in this order
    And the menu offers no entries

  Scenario: Me keeps the athlete profile, apart from the garage
    When I press "Profile"
    Then the page shows the section "Training zones" and no section "Garage"

  Scenario: The garage opens in a dialog over the main screen and Back closes it
    When I press "Garage"
    Then the "garage" screen is shown in a dialog over the "main" screen
    And the page offers no "Save" button
    And the screen is not marked as a preview
    And the page shows the section "Drivetrain" and no section "Start gear"
    When I press Back
    Then the "main" screen is shown
    And no dialog is shown

  Scenario: The garage describes the drivetrain by its setup and the range of its teeth
    When I press "Garage"
    Then the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50" and "Cassette: 11–34"

  Scenario: The garage shows the bicycle in a picture that credits its photographer
    When I press "Garage"
    Then the garage shows the picture "pictures/bicycle.jpg" beside its settings
    And the garage picture's credits read "Photo: Valentin Zickner, Unsplash"

  Scenario: A change is kept at once and handed to the next ride
    When I press "Garage"
    And I press "Raise the weight"
    And I press "Raise the weight"
    And I press "Semi-synchro"
    Then the button "Semi-synchro" is on
    And the garage shows the weight "11.0 kg"
    And the latest bicycle handed to the next ride weighs 11 kg in "semi-synchro" mode
    When ridrs restarted
    And I reload the UI
    And I press "Garage"
    Then the garage shows the weight "11.0 kg"
    And the button "Semi-synchro" is on

  Scenario: The garage is used with the keyboard alone
    When I move the focus to "Garage"
    And I press Enter
    Then the "garage" screen is shown in a dialog over the "main" screen
    When I press the arrow key "Down"
    Then the focus is on "Close"
    When I press the arrow key "Down"
    Then the focus is on "Name"
    When I press the arrow key "Down"
    And I press the arrow key "Down"
    And I press the arrow key "Down"
    And I press the arrow key "Down"
    And I press the arrow key "Down"
    Then the focus is on "Full synchro"
    When I press Enter
    Then the button "Full synchro" is on
    When I press Back
    Then the "main" screen is shown
    And the focus is on "Garage"

  Scenario: The gear widget shows and shifts the chainring and the sprocket
    When I start a free ride
    Then eventually the virtual gear widget shows gear "1×7" in "34 × 17"
    When I move the focus to "Chainring"
    And I press the arrow key "Up"
    Then eventually the virtual gear widget shows gear "2×7" in "50 × 17"
    When I move the focus to "Sprocket"
    And I press the arrow key "Up"
    Then eventually the virtual gear widget shows gear "2×8" in "50 × 15"
