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

  Scenario: The rider chooses the make, the groupset, its chainrings and its cassette
    When I press "Garage"
    Then the garage offers "Shimano, SRAM, Campagnolo, Single-speed" as the "Make" with "Shimano" on
    When I choose "SRAM" as the "Make" in the garage
    Then the garage offers "AXS 2 × 12, XPLR AXS 1 × 13, Eagle AXS 1 × 12" as the "Groupset" with "AXS 2 × 12" on
    And the garage offers "Manual, Compensating, Sequential" as the "Shifting mode" with "Manual" on
    When I choose "XPLR AXS 1 × 13" as the "Groupset" in the garage
    Then the garage offers "38, 40, 42, 44, 46" as the "Chainrings" with "42" on
    And the garage offers "10-46" as the "Cassette" with "10-46" on
    And the garage offers "Manual" as the "Shifting mode" with "Manual" on
    When I choose "38" as the "Chainrings" in the garage
    Then the garage shows the drivetrain "SRAM XPLR AXS 1 × 13" with "Chainrings: 38" and "Cassette: 10–46"
    And the garage shows the gears "13 gears, 0.83 to 3.80"
    And the bicycle handed to the next ride has the groupset "sram-xplr-axs-1x13", the chainrings "38" and the sprockets "46 38 32 28 24 21 19 17 15 13 12 11 10"
    When ridrs restarted
    And I reload the UI
    And I press "Garage"
    Then the garage shows the drivetrain "SRAM XPLR AXS 1 × 13" with "Chainrings: 38" and "Cassette: 10–46"

  Scenario: A new drivetrain starts in the gear of the nearest ratio
    When I press "Garage"
    And I choose "SRAM" as the "Make" in the garage
    Then the bicycle handed to the next ride starts in 48 × 24

  Scenario: A single-speed's chainring and cog are set by their teeth
    When I press "Garage"
    And I choose "Single-speed" as the "Make" in the garage
    Then the garage shows the "Chainring" "48" and the "Cog" "17"
    And the garage offers no "Groupset", "Chainrings", "Cassette" or "Shifting mode"
    When I press "Raise the chainring"
    And I press "Lower the cog"
    And I press "Lower the cog"
    Then the garage shows the "Chainring" "49" and the "Cog" "15"
    And the bicycle handed to the next ride has the groupset "single-speed", the chainrings "49" and the sprockets "15"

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

  Scenario: With one chainring the gear widget shows the sprocket's position and shifts the rear only
    Given the garage holds a bicycle with the groupset "shimano-grx-di2-1x12", the chainrings "40" and the cassette "10-45" in "manual" mode starting in 40 × 21
    And ridrs restarted
    And I reload the UI
    When I start a free ride
    Then eventually the virtual gear widget shows gear "7" in "40 × 21"
    And the virtual gear widget's chainring takes no focus
    When I move the focus to "Sprocket"
    And I press the arrow key "Up"
    Then eventually the virtual gear widget shows gear "8" in "40 × 18"

  Scenario: A single-speed's gear widget shows its teeth and nothing to shift
    Given the garage holds a bicycle with the groupset "single-speed", the chainrings "48" and the cassette "16" in "manual" mode starting in 48 × 16
    And ridrs restarted
    And I reload the UI
    When I start a free ride
    Then eventually the virtual gear widget shows "48 × 16"
    And the virtual gear widget has nothing to focus
