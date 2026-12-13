@ui @training
Feature: A built-in workout is planned at the length the rider chooses
  The details of a template workout have the row "Duration" (ADR 0174). "Plan" takes the workout
  at that length back to the week, which asks for a day: every day that takes a workout offers
  "Plan on <day>", and Back plans nothing. The planned entry has the workout at that length, in
  the calendar of ridrs on this device as in intervals.icu, and the next ride rides it so.
  Planning is off the ride path, but the choice of a day works with the arrows, Enter and Back.

  Here intervals.icu, the browser and the secret store are simulated. It is Wednesday 4 November
  2026.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-workout-chart, ui-area-training, library-ridrs, ui-area-me, ui-settings, profile-local, planner-intervals-icu, ui-training-plan, ui-workout-details, ui-workout-editor, ui-next-ride" together with the simulated intervals.icu
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg

  Scenario: Planned from the details at a shorter length in the calendar of this device
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Down"
    And I press the arrow key "Down"
    And I press Enter
    Then the details of the workout show the duration "55 min"
    When I move the focus to "Plan"
    And I press Enter
    Then the week asks for a day for "Sweet Spot 3×11"
    And the week offers no day before "Wednesday"
    When I move the focus to "Plan on Thursday"
    And I press Enter
    Then the week asks for no day
    And the calendar of "ridrs" plans "Sweet Spot 3×11" on "2026-11-05" with a workout of 55 min
    And the calendar of "ridrs" plans "Sweet Spot 3×11" from the library workout "sweet-spot-3x12" at 55 min

  Scenario: Back plans nothing
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I move the focus to "Plan"
    And I press Enter
    Then the week asks for a day for "Sweet Spot 3×12"
    When I press Back
    Then the week asks for no day
    And the library lists the workout "Sweet Spot 3×12" of "ridrs" with "63 min"
    And the calendar of "ridrs" plans nothing

  Scenario: Planned in intervals.icu at a longer length, with its content
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I move the focus to "Duration"
    And I press Enter
    And I press the arrow key "Up"
    And I press the arrow key "Up"
    And I press the arrow key "Up"
    And I press Enter
    And I move the focus to "Plan"
    And I press Enter
    And I move the focus to "Plan on Thursday"
    And I press Enter
    Then intervals.icu received "POST /api/v1/athlete/0/events" with the body:
      | category         | WORKOUT             |
      | start_date_local | 2026-11-05T00:00:00 |
      | type             | VirtualRide         |
      | name             | Sweet Spot 3×13     |
    And the event created in intervals.icu lasts 75 min
