@ui @training
Feature: The rider chooses where the planned workouts come from
  The planned workouts (the calendar) are a data type with one chosen source (ADR 0075): ridrs on
  this device, whose workouts are the workouts the rider put in the Training area's calendar this
  week, from today on (not the sample entries the area starts with), or intervals.icu, whose workouts are its planned rides of the next 14 days. The settings page
  has a row "Planned workouts" beside the athlete profile's, and the next ride on the Ride page
  follows the chosen source. Until the rider chooses, a service whose account they connected
  is the source, also when they connect it later; without one, ridrs on this device is, and the account
  in Data & connections still offers to connect the service.

  Here intervals.icu, the browser and the secret store are simulated. It is Wednesday 4 November
  2026; the Training area starts with workouts on Tuesday, Thursday and Saturday.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-training, library-ridrs, profile-local, planner-intervals-icu, ui-training-plan, ui-next-ride, ui-area-me" together with the simulated intervals.icu
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And intervals.icu plans:
      | date       | type | name         | duration | load |
      | 2026-11-06 | Ride | Threshold 20 | 1h       | 80   |

  Scenario: Settings lists every provider of the planned workouts
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the row "Planned workouts" offers "ridrs (this device), intervals.icu"
    And the row "Planned workouts" has "ridrs (this device)" chosen
    And the row "Planned workouts" shows the status "Ready"

  Scenario: Without an account the card shows no sample workout and offers to connect
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride reads "No workout planned"
    And the next ride reads "ridrs (this device)"
    And the intervals.icu account in the settings offers a "Connect intervals.icu" button

  Scenario: A workout the rider schedules in the Training area is the next workout
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I drag the workout "Gentle Waves" onto "Thursday"
    And I press Back
    Then the next ride shows the planned workout:
      | day  | Tomorrow      |
      | name | Gentle Waves |

  Scenario: Connecting the service later makes it the source until the rider chooses
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Connect intervals.icu" in the settings
    And the athlete approves the sign-in
    Then the next ride shows the planned workout:
      | name | Threshold 20 |
    When I press "Settings"
    Then the row "Planned workouts" has "intervals.icu" chosen
    And the row "Athlete profile" has "intervals.icu" chosen

  Scenario: A connected account is the source when the rider has not chosen one
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    Then the next ride shows the planned workout:
      | name | Threshold 20 |
    When I press "Settings"
    Then the row "Planned workouts" has "intervals.icu" chosen
    And the row "Planned workouts" shows a status starting with "Ready"

  Scenario: The next ride follows the choice
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press the chip "ridrs (this device)" of the row "Planned workouts"
    And I press Back
    Then the next ride reads "No workout planned"
    And the intervals.icu account in the settings offers no "Connect intervals.icu" button
    When I press "Settings"
    And I press the chip "intervals.icu" of the row "Planned workouts"
    And I press Back
    Then the next ride shows the planned workout:
      | name | Threshold 20 |

  Scenario: The choice of the calendar is kept when ridrs restarts, apart from the profile's
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press the chip "ridrs (this device)" of the row "Planned workouts"
    And ridrs restarted
    And I reload the UI
    And I press "Settings"
    Then the row "Planned workouts" has "ridrs (this device)" chosen
    And the row "Athlete profile" has "intervals.icu" chosen

  Scenario: A change in the Training area reaches the next ride
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I drag the workout "Gentle Waves" onto "Thursday"
    And I drag the workout "Sweet Spot 3×12" onto "Saturday"
    And I drag the planned workout "Gentle Waves" onto "Sunday"
    And I press Back
    Then the next ride shows the planned workout:
      | day  | Sat 7 Nov       |
      | name | Sweet Spot 3×12 |

  Scenario: Offline, the calendar of intervals.icu is marked
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the local time is "2026-11-04 09:30"
    And the host is restarted while intervals.icu is unreachable
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the row "Planned workouts" has "intervals.icu" chosen
    And the row "Planned workouts" shows a status starting with "Offline · last loaded"

  Scenario: The settings are in German
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press "Deutsch"
    Then the row "Geplante Trainings" offers "ridrs (dieses Gerät), intervals.icu"
    And the row "Geplante Trainings" shows the status "Bereit"
