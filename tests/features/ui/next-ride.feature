@ui @training
Feature: The next ride is prepared in a tile on the Ride page
  The rider prepares the next ride in a tile on the Ride page (ADR 0096, ADR 0123): a route dragged
  from the routes below and a workout chosen with Ride next in its details are put into it, and it
  is kept across a restart. A part is taken out with its Remove button or by dragging it onto the
  bin, and the bin keeps nothing of it. Start opens the briefing with both fixed. A ride that
  finishes with everything the next ride holds clears it; another ride leaves it.

  Here the routes are fixtures and nothing is planned. It is Wednesday 4 November 2026.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-briefing, ui-route-profile, ui-workout-chart, ui-workout-details, ui-area-ride, ui-landscape-demo, ui-area-training, library-ridrs, profile-local, ui-settings, ui-next-ride, ui-recycle-bin" together with a test device plugin "test-device"
    And the briefing fixture routes are installed
    And the local time is "2026-11-04 08:00"
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The next ride is a tile on the Ride page, and the menu has none
    Then the next ride is a tile on the Ride page
    And the menu holds no next ride

  Scenario: The next ride is empty at first and cannot be started
    Then the next ride holds no workout
    And the next ride holds no route
    And the next ride reads "No workout planned"
    And the next ride cannot be started yet

  Scenario: A workout and a route put into the next ride are kept across a restart
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    Then the next ride holds the workout "Sweet Spot 3×12"
    When I drag the route "Short loop" onto the next ride
    Then the next ride holds the route "Short loop"
    And the next ride says the workout is "Chosen by you"
    When ridrs restarted
    And I reload the UI
    Then the next ride holds the workout "Sweet Spot 3×12"
    And the next ride holds the route "Short loop"

  Scenario: A workout set again takes the place of the first
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press Back
    And I open the details of the workout "Gentle Waves"
    And I press "Ride next" in the details
    And I press "Ride"
    Then the next ride holds the workout "Gentle Waves"

  Scenario: A part taken out with its button or dragged onto the bin leaves the next ride
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    And I drag the route "Short loop" onto the next ride
    Then the next ride holds the workout "Sweet Spot 3×12"
    And the next ride holds the route "Short loop"
    When I drag the workout of the next ride onto the bin
    Then the next ride holds no workout
    And the next ride holds the route "Short loop"
    And the bin in the menu counts 0 items
    When I press "Remove route"
    Then the next ride holds no route

  Scenario: Start next ride opens the briefing with both fixed, and the finished ride clears it
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    And I drag the route "Short loop" onto the next ride
    Then the next ride holds the route "Short loop"
    When I press "Start next ride"
    Then the "briefing" screen is shown
    And the briefing shows the workout "Sweet Spot 3×12"
    And the briefing marks the workout as fixed
    And the briefing shows the route "Short loop"
    And the briefing marks the route as fixed
    When I start the ride in the briefing
    Then 1 ride was requested
    And the latest ride request names the route "short-loop"
    And the latest ride request carries the workout "Sweet Spot 3×12"
    When I press "Finish ride"
    Then the next ride holds no workout
    And the next ride holds no route

  Scenario: A ride with another workout leaves the next ride
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I move the focus to "No workout"
    And I press Enter
    And I press Enter
    And I start the ride in the briefing
    And I press "Finish ride"
    Then the next ride holds the workout "Sweet Spot 3×12"

  Scenario: The next ride is started with the keyboard alone
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    And I move the focus to "Start next ride"
    And I press Enter
    Then the "briefing" screen is shown
    When I move the focus to "Free ride"
    And I press Enter
    And I press Enter
    Then the briefing shows the workout "Sweet Spot 3×12"

  Scenario: On wide screens the landscape opens up beside the next ride
    Then the main screen's breakpoint is "wide"
    And the picture behind the greeting is cut by two parallel diagonal bands
    And the next ride is a tile on the Ride page
    And the wide greeting is filled with the accent below the question
    And both diagonal bands end within the first five columns on wide screens
    And the next ride shades its text more than the greeting on wide screens
    And the next ride extends past both bands without shifting its content
    And the wide picture softens below the bottom edge of the first row

  Scenario: The next ride is one glass panel over two diagonal bands, open to the right
    Then the picture behind the greeting is cut by two parallel diagonal bands
    And the workout and the route of the next ride are no cards within it
    And the next ride has no picture of its own
    And the glass and the edge of the next ride fade out before its right side
    And the top edge of the next ride runs further to the right than the rest of its edge

  Scenario: The next ride is shown on a narrow window
    Given the main screen is 600 px wide
    Then the next ride is a tile on the Ride page

  Scenario: The next ride speaks German
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    Then the next ride reads "Nächste Fahrt"
    And the next ride reads "Kein Workout geplant"
    And the next ride reads "Strecke von unten hierher ziehen"

  @briefing-handoff
  Scenario: A refused route stays in the details and Go retries with the selected route
    Given the next briefing handoff fails
    When I press "Short loop"
    And I move the focus to "Go"
    And I press Enter
    Then the briefing handoff error is announced
    And the focus is on "Go"
    And 0 rides were requested
    When I press Enter
    Then the "briefing" screen is shown
    And the briefing asks for the workout
    When I move the focus to "No workout"
    And I press Enter
    And I press Enter
    Then the briefing marks the route as fixed
    And the briefing shows the route "Short loop"

  @briefing-handoff
  Scenario: A refused workout stays in the details and Ride retries with the selected workout
    Given the next briefing handoff fails
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I move the focus to "Ride Sweet Spot 3×12"
    And I press Enter
    Then the briefing handoff error is announced
    And the focus is on "Ride Sweet Spot 3×12"
    And 0 rides were requested
    When I press Enter
    Then the "briefing" screen is shown
    And the briefing asks for the route
    When I move the focus to "Free ride"
    And I press Enter
    And I press Enter
    Then the briefing marks the workout as fixed
    And the briefing shows the workout "Sweet Spot 3×12"

  @briefing-handoff
  Scenario: A refused next ride keeps both choices for a keyboard retry
    Given the next briefing handoff fails
    When I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    And I drag the route "Short loop" onto the next ride
    And I move the focus to "Start next ride"
    And I press Enter
    Then the briefing handoff error is announced
    And the focus is on "Start next ride"
    And 0 rides were requested
    When I press Enter
    Then the "briefing" screen is shown
    And the briefing shows the route "Short loop"
    And the briefing shows the workout "Sweet Spot 3×12"

  @briefing-handoff
  Scenario: Leaving the route details retires an outstanding handoff
    Given the next briefing handoff waits
    When I press "Short loop"
    And I move the focus to "Go"
    And I press Enter
    And I press Enter
    And I press Back
    And the briefing handoff completes
    Then the "main" screen is shown
    And the page offers a "Short loop" button
    And 0 rides were requested
