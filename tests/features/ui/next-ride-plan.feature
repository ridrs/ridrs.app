@ui @training
Feature: The plan fills the next ride by itself
  The next ride takes the workout the plan wants now by itself and lets it go once it is ridden
  (ADR 0123): today's planned workout, or a missed one until the next planned day comes. A workout
  the rider chose is never replaced; taking it out brings today's planned workout back. A planned
  workout the rider takes out stays out for its day, and a missed one the rider replaced does not
  come back. The rides done of every provider tell what was ridden, as in the Training area.

  Here intervals.icu, the browser and the secret store are simulated, and the routes are fixtures.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, history-ridrs, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-activity-screen, ui-debriefing, ui-settings, ui-area-ride, ui-landscape-demo, ui-area-training, library-ridrs, ui-area-me, ui-workout-chart, ui-workout-details, profile-local, planner-intervals-icu, ui-training-plan, ui-next-ride, ui-recycle-bin" together with the simulated intervals.icu
    And the briefing fixture routes are installed
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the secret store holds a token for intervals.icu

  Scenario: A workout planned for today is in the next ride by itself
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name        | duration | load |
      | 2026-11-04 | Ride | VO2 Max 5×4 | 1h       | 80   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds the workout "VO2 Max 5×4"
    And the next ride says the workout is "Planned · intervals.icu"
    And the next ride shows the planned workout:
      | day | Today |

  Scenario: Without a plan for today the next ride names the next planned workout
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name         | duration | load |
      | 2026-11-05 | Ride | Gentle Waves | 1h       | 50   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds no workout
    And the next ride shows the planned workout:
      | day  | Tomorrow     |
      | name | Gentle Waves |

  Scenario: A workout planned for tomorrow is in the next ride the next morning
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name         | duration | load |
      | 2026-11-05 | Ride | Gentle Waves | 1h       | 50   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds no workout
    When ridrs is opened again at "2026-11-05 07:00"
    Then the next ride holds the workout "Gentle Waves"

  Scenario: Today's workout ridden in ridrs leaves the next ride
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans "Sweet Spot 3x12" on "2026-11-04" with the steps:
      | step     | duration | power  |
      | warmup   | 10m      | 50-75% |
      | repeat   | 3x       |        |
      | -        | 12m      | 90%    |
      | -        | 4m       | 55%    |
      | cooldown | 5m       | 60-40% |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds the workout "Sweet Spot 3x12"
    When I press "Start next ride"
    And I move the focus to "Short loop"
    And I press Enter
    And I press Enter
    And I press Enter
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save & upload"
    Then the "main" screen is shown
    And the next ride holds no workout
    And the next ride reads "Today's workout done"

  Scenario: Today's workout done outside ridrs leaves the next ride
    Given the local time is "2026-11-04 18:00"
    And intervals.icu plans:
      | date       | type | name         | duration | load |
      | 2026-11-04 | Ride | Threshold 20 | 1h       | 80   |
    And intervals.icu has done:
      | date       | type | name         | duration | load |
      | 2026-11-04 | Ride | Threshold 20 | 1h       | 81   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds no workout
    And the next ride reads "Today's workout done"

  Scenario: Of two workouts planned today, the second follows once the first is done
    Given the local time is "2026-11-04 18:00"
    And intervals.icu plans:
      | date       | type | name         | duration | load |
      | 2026-11-04 | Ride | Threshold 20 | 1h       | 80   |
      | 2026-11-04 | Ride | Recovery 30  | 30m      | 20   |
    And intervals.icu has done:
      | date       | type | name         | duration | load |
      | 2026-11-04 | Ride | Threshold 20 | 1h       | 81   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds the workout "Recovery 30"

  Scenario: A workout the rider chose is not replaced, and the planned one is offered
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name        | duration | load |
      | 2026-11-04 | Ride | VO2 Max 5×4 | 1h       | 80   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Training"
    And I open the details of the workout "Gentle Waves"
    And I press "Ride next" in the details
    And I press "Ride"
    Then the next ride holds the workout "Gentle Waves"
    And the next ride offers the planned workout "VO2 Max 5×4"
    When I press "Take planned workout"
    Then the next ride holds the workout "VO2 Max 5×4"

  Scenario: Taking out the rider's workout brings today's planned workout back
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name        | duration | load |
      | 2026-11-04 | Ride | VO2 Max 5×4 | 1h       | 80   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Training"
    And I open the details of the workout "Gentle Waves"
    And I press "Ride next" in the details
    And I press "Ride"
    And I press "Remove workout"
    Then the next ride holds the workout "VO2 Max 5×4"

  Scenario: Today's planned workout taken out stays out until the next planned day
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name         | duration | load |
      | 2026-11-04 | Ride | VO2 Max 5×4  | 1h       | 80   |
      | 2026-11-05 | Ride | Gentle Waves | 1h       | 50   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Remove workout"
    Then the next ride holds no workout
    And the next ride offers the planned workout "VO2 Max 5×4"
    When ridrs restarted
    And I reload the UI
    Then the next ride holds no workout
    When ridrs is opened again at "2026-11-05 07:00"
    Then the next ride holds the workout "Gentle Waves"

  Scenario: Today's planned workout moved to the bin leaves the next ride
    Given the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name        | duration | load |
      | 2026-11-04 | Ride | VO2 Max 5×4 | 1h       | 80   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds the workout "VO2 Max 5×4"
    When I press "Training"
    And I drag the planned workout "VO2 Max 5×4" into the bin
    And I press "Ride"
    Then the next ride holds no workout

  Scenario: A missed workout can be caught up while no other day is planned
    Given the local time is "2026-11-03 08:00"
    And intervals.icu plans:
      | date       | type | name           | duration | load |
      | 2026-11-02 | Ride | Threshold 3×10 | 1h       | 80   |
      | 2026-11-05 | Ride | Gentle Waves   | 1h       | 50   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds the workout "Threshold 3×10"
    And the next ride says the workout is "Missed · intervals.icu"
    And the next ride shows the planned workout:
      | day | Mon 2 Nov |
    When ridrs is opened again at "2026-11-04 07:00"
    Then the next ride holds the workout "Threshold 3×10"

  Scenario: The next planned day takes the place of a missed workout, and the route stays
    Given the local time is "2026-11-03 08:00"
    And intervals.icu plans:
      | date       | type | name           | duration | load |
      | 2026-11-02 | Ride | Threshold 3×10 | 1h       | 80   |
      | 2026-11-05 | Ride | Gentle Waves   | 1h       | 50   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I drag the route "Short loop" onto the next ride
    And ridrs is opened again at "2026-11-05 07:00"
    Then the next ride holds the workout "Gentle Waves"
    And the next ride holds the route "Short loop"

  Scenario: A missed workout ridden later leaves the next ride
    Given the local time is "2026-11-03 18:00"
    And intervals.icu plans:
      | date       | type | name           | duration | load |
      | 2026-11-02 | Ride | Threshold 3×10 | 1h       | 80   |
      | 2026-11-05 | Ride | Gentle Waves   | 1h       | 50   |
    And intervals.icu has done:
      | date       | type | name           | duration | load |
      | 2026-11-03 | Ride | Threshold 3×10 | 1h       | 79   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds no workout
    And the next ride shows the planned workout:
      | day  | Thu 5 Nov    |
      | name | Gentle Waves |

  Scenario: A missed workout the rider replaced does not come back
    Given the local time is "2026-11-03 08:00"
    And intervals.icu plans:
      | date       | type | name           | duration | load |
      | 2026-11-02 | Ride | Threshold 3×10 | 1h       | 80   |
      | 2026-11-05 | Ride | Gentle Waves   | 1h       | 50   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Training"
    And I open the details of the workout "Sweet Spot 3×12"
    And I press "Ride next" in the details
    And I press "Ride"
    And I press "Remove workout"
    Then the next ride holds no workout
    And the next ride offers no planned workout

  Scenario: Of two missed days only the later one is offered, and the earlier never comes back
    Given the local time is "2026-11-04 18:00"
    And intervals.icu plans:
      | date       | type | name           | duration | load |
      | 2026-11-02 | Ride | Threshold 3×10 | 1h       | 80   |
      | 2026-11-03 | Ride | Tempo 2×20     | 1h       | 70   |
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride holds the workout "Tempo 2×20"
    When intervals.icu has done:
      | date       | type | name       | duration | load |
      | 2026-11-04 | Ride | Tempo 2×20 | 1h       | 70   |
    And ridrs is opened again at "2026-11-04 19:00"
    Then the next ride holds no workout

  Scenario: The plan is read from 13 days back
    Given the local time is "2026-11-04 08:00"
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then intervals.icu was asked for the planned workouts from "2026-10-22" to "2026-11-17"
