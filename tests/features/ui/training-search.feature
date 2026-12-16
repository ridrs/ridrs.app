@ui
Feature: Find today's ride or workout in the live catalogues
  Background:
    Given the ridrs plugins "activity-session, recording-session, history-ridrs, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-debriefing, ui-landscape-demo, ui-area-ride, ui-route-profile, video-source-scenic, download-ride-package, ui-search, ui-settings, ui-area-training, library-ridrs, ui-workout-details, profile-local" together with a test device plugin "test-device"
    And the memory storage is used
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: An hour for a hilly route in France
    When I press "Search"
    And I press "Routes"
    And I press "60 min"
    And I press "Terrain: Hilly"
    And I press "Country: France"
    And I press "Distance: ≤ 15 km"
    And I press "Ascent: ≤ 250 m"
    And I press "Uphill grade: ≤ 5 %"
    Then the search result "Rousset - 3 - Pontaix, Chamaloc" reads "France"
    When I type "petit" into "Search"
    Then the search finds "Le petit Menglonnais"
    And the search result "Le petit Menglonnais" reads "100 % video"
    And the search result "Le petit Menglonnais" reads "Not available offline"
    And the search result "Le petit Menglonnais" reads "175 W"
    When I open the search result "Le petit Menglonnais"
    Then the route details read "France"

  Scenario: Combine a workout goal, training load and time in a power zone
    When I press "Search"
    And I press "Workouts"
    And I press "90 min"
    And I press "Goal: Sweet spot"
    And I press "Load: 51–100 TSS"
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
    And I press "Search"
    And I press "Routes"
    And I press "Offline only"
    And I press "History: Last ridden"
    Then the search finds "Demo course"
    And the search result "Demo course" reads "Available offline"
    When I press "History: Unridden"
    Then the search finds "Trainer test course"

  Scenario: German search uses the full budget and resets the filters
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    And I press "Suche"
    Then the "search" screen is shown in a dialog over the "main" screen
    And the search result "Le petit Menglonnais" reads "Frankreich"
    And the focus is on "Suche"
    When I press the arrow key "Down"
    Then the focus is on "Routen"
    When I press Enter
    And I move the focus to "60 min"
    And I press Enter
    And I press "Profil: Hügelig"
    And I press "Land: Frankreich"
    Then the search result "Source de la Drôme - 1 - Col de Prémol" reads "58 min"
    And the search result "Source de la Drôme - 1 - Col de Prémol" reads "Frankreich"
    When I press "Zurücksetzen"
    And I type "marburg -" into "Suche"
    Then the search finds "Marburg - Lahntal"
