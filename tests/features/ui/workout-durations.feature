@ui @training
Feature: A built-in workout is ridden at the length the rider chooses
  The built-in workouts are templates (ADR 0174): the library lists each one once, at its usual
  length. Below the workout, the briefing has the row "Duration": the arrows Up and Down change it
  by 5 minutes within the template's recommended range, as a spinbutton's do, and the name, the chart, the numbers and
  the ride follow. At its usual length a workout is exactly the one of before. The choice is
  remembered with the workout. The FTP ramp test has one length, so it has no such row. The
  details of a workout have the same row; Ride, Ride next and Edit take its length.
  Everything on the ride path works with the arrows, Enter and Back alone (AGENTS.md rule 12).

  Here intervals.icu, the browser and the secret store are simulated; the routes are fixtures. It
  is Wednesday 4 November 2026.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-workout-chart, ui-garage, ui-devices, ui-area-ride, ui-landscape-demo, ui-area-training, library-ridrs, ui-area-me, ui-settings, profile-local, planner-intervals-icu, ui-training-plan, ui-workout-details, ui-workout-editor, ui-next-ride" together with the simulated intervals.icu
    And the briefing fixture routes are installed
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the secret store holds a token for intervals.icu
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg

  Scenario: The library lists every built-in workout once, at its usual length
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    Then the library lists 17 workouts of "ridrs", each name once
    And the library lists the workout "Sweet Spot 3×12" of "ridrs" with "63 min"

  Scenario: With the keyboard alone the duration is chosen and the ride follows it
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Short loop"
    And I press Enter
    And I move the focus to "Go"
    And I press Enter
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press Enter
    Then the briefing offers the duration "63 min"
    When I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down"
    And I press the arrow key "Down"
    Then the briefing offers the duration "55 min"
    And the briefing shows the workout "Sweet Spot 3×11"
    And the focus is on "Duration"
    When I press Enter
    And I press the arrow key "Down"
    Then the briefing offers the duration "55 min"
    And the focus is not on "Duration"
    When I move the focus to "Start Ride"
    And I press Enter
    Then 1 ride was requested
    And the latest ride request carries the workout "Sweet Spot 3×11"
    And the latest ride request carries a workout of 55 min
    And the latest ride request names the library workout "sweet-spot-3x12" at 55 min
    And the latest ride request has a step of 225 W

  Scenario: At its usual length the workout is the one of before
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I press "Free ride"
    And I press "Confirm"
    And I start the ride in the briefing
    Then the latest ride request carries the built-in workout "sweet-spot-3x12" as it was at its usual length

  Scenario: The briefing offers the last duration of the workout again
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Short loop"
    And I press Enter
    And I move the focus to "Go"
    And I press Enter
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press Enter
    And I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Up"
    And I press the arrow key "Up"
    And I press the arrow key "Up"
    And I press Back
    Then the briefing offers the duration "75 min"
    When I move the focus to "Start Ride"
    And I press Enter
    And I press Back
    Then the "main" screen is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    Then the briefing offers the duration "75 min"
    And the briefing shows the workout "Sweet Spot 3×13"

  Scenario: The duration stays within the recommended range
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I press "Free ride"
    And I press "Confirm"
    And I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down" 10 times
    Then the briefing offers the duration "45 min"
    And the duration "Duration" cannot be made shorter

  Scenario: The FTP ramp test has one length
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I press "FTP Ramp Test"
    And I press "Ride FTP Ramp Test"
    And I press "Free ride"
    And I press "Confirm"
    Then the briefing shows the workout "FTP Ramp Test"
    And the briefing has no duration to choose

  Scenario: The details choose the duration that Ride takes into the briefing
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    Then the details of the workout show the duration "63 min"
    When I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down" 4 times
    Then the details of the workout show the duration "45 min"
    And the details of the workout show the name "Sweet Spot 2×13"
    When I press "Ride Sweet Spot 2×13"
    And I press "Free ride"
    And I press "Confirm"
    Then the briefing offers the duration "45 min"
    And the briefing shows the workout "Sweet Spot 2×13"

  Scenario: Ride next keeps the duration
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down" 4 times
    And I press "Ride next" in the details
    And I press "Ride"
    Then the next ride holds the workout "Sweet Spot 2×13"
    When I drag the route "Short loop" onto the next ride
    And I press "Start next ride"
    And I press "Free ride"
    And I press "Confirm"
    Then the briefing shows the workout "Sweet Spot 2×13"
    And the briefing offers the duration "45 min"

  Scenario: Edit makes a copy of the workout at the chosen duration
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down" 4 times
    And I press "Edit as a copy"
    Then the editor shows a workout of 45 min

