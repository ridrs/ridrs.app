@ui
Feature: Find today's ride or workout in the live catalogues
  Background:
    Given the ridrs plugins "activity-session, recording-session, history-ridrs, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-debriefing, ui-landscape-demo, ui-area-ride, ui-route-profile, video-source-scenic, download-ride-package, ui-settings, ui-area-training, library-ridrs, ui-workout-details, profile-local" together with a test device plugin "test-device"
    And the memory storage is used
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: An hour for a hilly route in France
    When I press "Filters"
    And I set the search slider "Duration to" to 60
    And I press "Terrain"
    And I press "Terrain: Hilly"
    And I press "Country"
    And I press "Country: France"
    And I set the search slider "Distance to" to 15
    And I set the search slider "Ascent to" to 250
    And I set the search slider "Uphill grade to" to 5
    Then the search result "Rousset - 3 - Pontaix, Chamaloc" reads "France"
    When I type "petit" into "Search"
    Then the search finds "Le petit Menglonnais"
    And the search result "Le petit Menglonnais" reads "100 % video"
    And the search result "Le petit Menglonnais" reads "Not available offline"
    And the search result "Le petit Menglonnais" reads "175 W"
    When I open the search result "Le petit Menglonnais"
    Then the route details read "France"

  Scenario: Combine a workout goal, training load and time in a power zone
    When I press "Training"
    Then the "training" screen is shown
    When I press "Filters"
    And I set the search slider "Duration to" to 90
    And I press "Goal"
    And I press "Goal: Sweet spot"
    And I set the search slider "Load from" to 51
    And I set the search slider "Load to" to 100
    Then the search slider "Load from" reads 51
    And the search slider "Load to" reads 100
    And I press "Power zone"
    And I press "Power zone: Z3"
    And I type "sweet" into "Search"
    Then the search finds "Sweet Spot 3×12"
    When I open the search result "Sweet Spot 3×12"
    Then the details of the workout show the duration "63 min"

  Scenario: Saved local rides distinguish two courses of the same world after a restart
    When I press "Demo course"
    And I press "Go"
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    Then the "main" screen is shown
    When ridrs restarted
    And I reload the UI
    And I press "Filters"
    And I press "Offline only"
    And I press "History"
    And I press "History: Last ridden"
    Then the search finds "Demo course"
    And the search result "Demo course" reads "Available offline"
    When I press "History"
    And I press "History: Unridden"
    Then the search finds "Trainer test course"

  Scenario: German search uses the full budget and resets the filters
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    Then no dialog is shown
    When I move the focus to "Suche"
    And the focus is on "Suche"
    When I press the arrow key "Down"
    Then the focus is on "Filter"
    When I press Enter
    Then the search result "Le petit Menglonnais" reads "Frankreich"
    When I move the focus to "Dauer von"
    And I press the key "Enter"
    Then the focus is on "Dauer bis"
    When I press the key "Home"
    And I press the key "PageUp"
    And I press the key "PageUp"
    Then the search slider "Dauer bis" reads 60
    And I press "Profil"
    And I press "Profil: Hügelig"
    And I press "Land"
    And I press "Land: Frankreich"
    Then the search result "Source de la Drôme - 1 - Col de Prémol" reads "58 min"
    And the search result "Source de la Drôme - 1 - Col de Prémol" reads "Frankreich"
    When I press "Zurücksetzen"
    And I type "marburg -" into "Suche"
    Then the search finds "Marburg - Lahntal"

  Scenario: Search by parts of a name in either order and clear the query independently
    When I press "Training"
    Then the "training" screen is shown
    When I type "3x12 SWEET" into "Search"
    Then the search finds "Sweet Spot 3×12"
    When I press "Clear search"
    Then the focus is on "Search"
    And the "training" screen is shown
    When I press "Ride"
    Then the "main" screen is shown
    When I type "premol drome" into "Search"
    Then the search finds "Source de la Drôme - 1 - Col de Prémol, Valdrôme - 1 - Col de Prémol"

  Scenario: Down from a typed query goes directly to its first result
    When I press "Training"
    Then the "training" screen is shown
    When I type "sweet 3x12" into "Search"
    And I press the arrow key "Down"
    Then the focus is on "Sweet Spot 3×12"
    When I press Enter
    Then the details of the workout show the duration "63 min"

  Scenario: Both ends of the duration range filter workouts and survive collapsing the panel
    When I press "Training"
    Then the "training" screen is shown
    When I type "sweet 3x12" into "Search"
    And I press "Filters"
    And I set the search slider "Duration from" to 65
    Then the search finds ""
    When I set the search slider "Duration from" to 60
    And I set the search slider "Duration to" to 65
    Then the search finds "Sweet Spot 3×12"
    When I press "Filters"
    And I press "Filters"
    Then the search slider "Duration from" reads 60
    And the search slider "Duration to" reads 65
    When I set the search slider "Duration to" to 55
    Then the search slider "Duration to" reads 60
    And the search finds ""
    When I press "Reset"
    Then the search slider "Duration from" reads 0
    And the search slider "Duration to" reads 365

  Scenario: Route sliders keep both limits and are independent of workout filters
    When I press "Filters"
    And I set the search slider "Distance from" to 10
    And I set the search slider "Distance to" to 40
    And I set the search slider "Ascent from" to 100
    And I set the search slider "Ascent to" to 600
    And I set the search slider "Uphill grade from" to 2
    And I set the search slider "Uphill grade to" to 8
    Then the search slider "Distance from" reads 10
    And the search slider "Ascent from" reads 100
    And the search slider "Uphill grade from" reads 2
    When I press "Training"
    Then the "training" screen is shown
    When I press "Filters"
    Then the search slider "Load from" reads 0
    When I press "Ride"
    Then the search slider "Distance from" reads 10
    When I press "Reset"
    Then the search slider "Distance from" reads 0
    And the search slider "Ascent from" reads 0
    And the search slider "Uphill grade from" reads 0

  Scenario: Catalogue UX finds a course by name and localised country and a workout by goal
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    And I type "frankreich petit" into "Suche"
    Then the search finds "Le petit Menglonnais"
    When I press "Training"
    Then the "training" screen is shown
    When I type "grundlage waves" into "Suche"
    Then the search finds "Gentle Waves"

  Scenario: Catalogue UX removes a hidden route preset without clearing the name or terrain
    When I type "petit" into "Search"
    And I press "Filters"
    And I press "Terrain"
    And I press "Terrain: Hilly"
    And I press "Favourites"
    And I press "Filters"
    Then the search finds ""
    When I press "Remove filter Favourites"
    Then the search finds "Le petit Menglonnais"
    When I press "Remove filter Terrain: Hilly"
    Then the focus is on "Search"
    And the search finds "Le petit Menglonnais"

  Scenario: Catalogue UX changes a time budget and keeps the remaining workout filters
    When I press "Training"
    Then the "training" screen is shown
    When I type "sweet 3x12" into "Search"
    And I press "Filters"
    And I press "Goal"
    And I press "Goal: Sweet spot"
    And I press "Up to 60 min"
    Then the search slider "Duration to" reads 60
    And the search finds ""
    When I press "Filters"
    And I press "Remove filter Duration: ≤ 60 min"
    Then the search finds "Sweet Spot 3×12"
    And the button "Remove filter Goal: Sweet spot" is enabled
    When I press the key "Enter"
    Then the focus is on "Sweet Spot 3×12"

  Scenario: Catalogue UX can return from the first range to the filters button
    When I press "Filters"
    And I move the focus to "Duration from"
    And I press the arrow key "Up"
    Then the focus is on "Filters"

  Scenario: Keep the query when removing all filters from an empty result
    When I type "petit" into "Search"
    And I press "Filters"
    And I press "Favourites"
    And I press "Country"
    And I press "Country: Germany"
    Then the search finds ""
    When I press "Clear filters"
    Then the focus is on "Search"
    And the search finds "Le petit Menglonnais"
    And the button "Favourites" is off

  Scenario: Down from the expanded filters goes to the first slider on either page
    When I press "Filters"
    And I move the focus to "Filters"
    And I press the arrow key "Down"
    Then the focus is on "Duration from"
    When I press "Training"
    Then the "training" screen is shown
    When I press "Filters"
    And I move the focus to "Filters"
    And I press the arrow key "Down"
    Then the focus is on "Duration from"

  Scenario: Closing the filter panel keeps the time limit and focus on the opener
    When I press "Training"
    Then the "training" screen is shown
    When I press "Filters"
    Then the search filter panel is open
    When I press "Up to 60 min"
    And I move the focus to "Duration from"
    And I press the arrow key "Up"
    Then the focus is on "Filters"
    When I press Enter
    Then the search filter panel is closed
    And the focus is on "Filters"
    And the button "Remove filter Duration: ≤ 60 min" is enabled
    When I press Enter
    Then the search slider "Duration to" reads 60
    When I type "sweet" into "Search"
    And I press "Up to 90 min"
    And I press "Show 1 result"
    Then the search filter panel is closed
    And the focus is on "Sweet Spot 3×12"
    And the button "Remove filter Duration: ≤ 90 min" is enabled
    When I press "Filters"
    And I move the focus to "Duration from"
    And I press Back
    Then the search filter panel is closed
    And the focus is on "Filters"
    When I press Enter
    Then the search slider "Duration to" reads 365

  Scenario: Closing a category first keeps the other route filters accessible
    When I press "Filters"
    And I press "Terrain"
    And I press the key "Escape"
    Then the focus is on "Terrain"
    And the search filter panel is open
    When I press Back
    Then the focus is on "Filters"
    And the search filter panel is closed
