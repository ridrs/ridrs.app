@ui
Feature: The garage
  The garage is a global action of the top bar, next to the profile (Me), and opens in a dialog over
  the page that is shown (ADR 0071); Me keeps the athlete profile apart from it.
  In the garage the rider sets the name and the weight of the bicycle; every such change is kept at
  once, without a Save, and handed to the next ride (ADR 0060). The garage sums up the drivetrain in
  a card; its Edit opens the drivetrain editor, a page inside the garage, where the make, the
  groupset, its chainrings and cassette and the shifting mode are a draft until Save changes (the
  make in a dropdown that keeps to the arrow keys, the shifting mode only where the groupset has more
  than one); Cancel
  throws the draft away, Reset to default sets the draft to the default drivetrain (ADR 0127). A ride
  starts in the gear the last one ended in, so the garage sets no start gear (ADR 0126). The garage
  works, so it carries no "Preview" label. In a ride the gear widget shows the gear large as its
  positions, front × rear, from 1×1 to 2×12, with the chainring and the sprocket below it, and the
  arrows shift the one that has the focus.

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

  Scenario: The garage sums up the drivetrain by its setup, the range of its teeth and its mode
    When I press "Garage"
    Then the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50", "Cassette: 11–34" and "Manual"
    And the garage offers no "Make", "Groupset", "Chainrings" or "Shifting mode"
    And the page offers a "Edit the drivetrain" button

  Scenario: The drivetrain editor is a page inside the garage, and Back returns to the garage
    When I press "Garage"
    And I press "Edit the drivetrain"
    Then the "garage" screen is shown in a dialog over the "main" screen
    And the screen shows the heading "Drivetrain editor"
    And the drivetrain editor is for the bicycle "My bike"
    And the page offers a "Back to the garage" button
    And the page offers a "Reset to default" button
    And the page offers a "Cancel" button
    And the page offers a "Save changes" button
    And the garage shows the picture "pictures/drivetrain.jpg" beside its settings
    And the drivetrain editor shows no subtitle and no count of gears
    And the button "Full synchro" explains "You shift with the right shifter only; the front switches by itself at the shift points."
    When I press Back
    Then the screen shows the heading "Garage"
    And the focus is on "Edit the drivetrain"
    When I press "Edit the drivetrain"
    And I press "Back to the garage"
    Then the screen shows the heading "Garage"
    When I press Back
    Then no dialog is shown

  Scenario: The editor keeps nothing until Save changes, and Cancel throws the draft away
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I press "Full synchro"
    And I choose "52-36" as the "Chainrings" in the garage
    Then the button "Full synchro" is on
    And the bicycle handed to the next ride shifts in "manual" mode
    When I press "Cancel"
    Then the screen shows the heading "Garage"
    And the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50", "Cassette: 11–34" and "Manual"
    When I press "Edit the drivetrain"
    Then the garage offers "Manual, Semi-synchro, Full synchro" as the "Shifting mode" with "Manual" on
    And the garage offers "50-34, 52-36" as the "Chainrings" with "50-34" on
    When I press "Full synchro"
    And I press "Save changes"
    Then the screen shows the heading "Garage"
    And the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50", "Cassette: 11–34" and "Full synchro"
    And the bicycle handed to the next ride shifts in "full-synchro" mode
    When ridrs restarted
    And I reload the UI
    And I press "Garage"
    Then the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50", "Cassette: 11–34" and "Full synchro"

  Scenario: Back from a changed draft goes to Save changes, and throws nothing away
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I press "Semi-synchro"
    And I press Back
    Then the screen shows the heading "Drivetrain editor"
    And the focus is on "Save changes"
    And the button "Semi-synchro" is on

  Scenario: Reset to default sets the draft to the default drivetrain, not the rest of the bicycle
    Given the garage holds a bicycle with the groupset "sram-axs-2x12", the chainrings "48-35" and the cassette "10-33" in "sequential" mode starting in 48 × 21
    And ridrs restarted
    And I reload the UI
    When I press "Garage"
    Then the garage shows the drivetrain "SRAM AXS 2 × 12" with "Chainrings: 35–48", "Cassette: 10–33" and "Sequential"
    When I press "Raise the weight"
    And I press "Edit the drivetrain"
    Then the garage offers "Manual, Compensating, Sequential" as the "Shifting mode" with "Sequential" on
    When I press "Reset to default"
    Then the garage offers "Shimano, SRAM, Campagnolo, Single-speed" as the "Make" with "Shimano" on
    And the garage offers "Di2 2 × 12, GRX Di2 1 × 12" as the "Groupset" with "Di2 2 × 12" on
    And the garage offers "50-34, 52-36" as the "Chainrings" with "50-34" on
    And the garage offers "11-30, 11-34" as the "Cassette" with "11-34" on
    And the garage offers "Manual, Semi-synchro, Full synchro" as the "Shifting mode" with "Manual" on
    And the bicycle handed to the next ride shifts in "sequential" mode
    When I press "Save changes"
    Then the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50", "Cassette: 11–34" and "Manual"
    And the garage shows the weight "10.5 kg"
    And the latest bicycle handed to the next ride weighs 10.5 kg in "manual" mode

  Scenario: The garage shows the bicycle in a picture that credits its photographer
    When I press "Garage"
    Then the garage shows the picture "pictures/bicycle.jpg" beside its settings
    And the garage picture's credits read "Photo: Valentin Zickner, Unsplash"

  Scenario: A change is kept at once and handed to the next ride
    When I press "Garage"
    And I press "Raise the weight"
    And I press "Raise the weight"
    Then the garage shows the weight "11.0 kg"
    And the latest bicycle handed to the next ride weighs 11 kg in "manual" mode
    When I press "Edit the drivetrain"
    And I press "Semi-synchro"
    And I press "Save changes"
    Then the latest bicycle handed to the next ride weighs 11 kg in "semi-synchro" mode
    When ridrs restarted
    And I reload the UI
    And I press "Garage"
    Then the garage shows the weight "11.0 kg"
    When I press "Edit the drivetrain"
    Then the button "Semi-synchro" is on

  Scenario: The rider chooses the make, the groupset, its chainrings and its cassette
    When I press "Garage"
    And I press "Edit the drivetrain"
    Then the garage offers "Shimano, SRAM, Campagnolo, Single-speed" as the "Make" with "Shimano" on
    When I choose "SRAM" as the "Make" in the garage
    Then the garage offers "AXS 2 × 12, XPLR AXS 1 × 13, Eagle AXS 1 × 12" as the "Groupset" with "AXS 2 × 12" on
    And the garage offers "Manual, Compensating, Sequential" as the "Shifting mode" with "Manual" on
    When I choose "XPLR AXS 1 × 13" as the "Groupset" in the garage
    Then the garage offers "38, 40, 42, 44, 46" as the "Chainrings" with "42" on
    And the garage offers "10-46" as the "Cassette" with "10-46" on
    And the garage offers no "Shifting mode"
    When I choose "38" as the "Chainrings" in the garage
    And I press "Save changes"
    Then the garage shows the drivetrain "SRAM XPLR AXS 1 × 13" with "Chainrings: 38", "Cassette: 10–46" and "Manual"
    And the bicycle handed to the next ride has the groupset "sram-xplr-axs-1x13", the chainrings "38" and the sprockets "46 38 32 28 24 21 19 17 15 13 12 11 10"
    When ridrs restarted
    And I reload the UI
    And I press "Garage"
    Then the garage shows the drivetrain "SRAM XPLR AXS 1 × 13" with "Chainrings: 38", "Cassette: 10–46" and "Manual"

  Scenario: A new drivetrain starts in the gear of the nearest ratio
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I choose "SRAM" as the "Make" in the garage
    And I press "Save changes"
    Then the bicycle handed to the next ride starts in 48 × 24

  Scenario: A single-speed's chainring and cog are set by their teeth
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I choose "Single-speed" as the "Make" in the garage
    Then the garage shows the "Chainring" "48" and the "Cog" "17"
    And the garage offers no "Groupset", "Chainrings", "Cassette" or "Shifting mode"
    When I press "Raise the chainring"
    And I press "Lower the cog"
    And I press "Lower the cog"
    Then the garage shows the "Chainring" "49" and the "Cog" "15"
    When I press "Save changes"
    Then the garage shows the drivetrain "Single-speed" with "Chainring: 49" and "Cog: 15"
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
    Then the focus is on "Edit the drivetrain"
    When I press Enter
    Then the screen shows the heading "Drivetrain editor"
    And the focus is on "Back to the garage"
    When I move the focus to "Full synchro"
    And I press Enter
    Then the button "Full synchro" is on
    When I press the arrow key "Down"
    Then the focus is on "Reset to default"
    When I move the focus to "Save changes"
    And I press Enter
    Then the screen shows the heading "Garage"
    And the focus is on "Edit the drivetrain"
    And the garage shows the drivetrain "Shimano Di2 2 × 12" with "Chainrings: 34–50", "Cassette: 11–34" and "Full synchro"
    When I press Back
    Then the "main" screen is shown
    And the focus is on "Garage"

  Scenario: The make is chosen from a dropdown with the keyboard alone
    When I press "Garage"
    And I press "Edit the drivetrain"
    And I move the focus to "Make: Shimano"
    And I press Enter
    Then the focus is on "Shimano"
    When I press the arrow key "Down"
    Then the focus is on "SRAM"
    When I press Back
    Then the screen shows the heading "Drivetrain editor"
    And the focus is on "Make: Shimano"
    When I press Enter
    And I move the focus to "SRAM"
    And I press Enter
    Then the focus is on "Make: SRAM"
    And the garage offers "AXS 2 × 12, XPLR AXS 1 × 13, Eagle AXS 1 × 12" as the "Groupset" with "AXS 2 × 12" on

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
