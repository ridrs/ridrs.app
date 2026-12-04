@ui @training @fake-timers
Feature: The ride menu as a live dashboard over a ride that goes on
  Menu on the activity screen opens the ride menu in a dialog over the ride (ADR 0147). It is no
  pause menu: the ride, its recording, the workout and the trainer go on while it is open, and its
  numbers follow the ride. A strip at the top shows the ride time, distance, power, heart rate and
  elevation; the right side shows how the ride's power and heart rate were distributed (a histogram
  of the time at each value, over bands of the athlete's zones, with the maximum and the average),
  the power, heart rate and target power of the ride so far in one chart, and the ride's stats.
  The left side holds the controls: the workout and the route as one card each, Devices, Settings
  and, set apart at its foot one above the other, Back to ride (focused) and Finish ride. The header has the
  form of the garage's: glyph, title and the sentence beneath, no logo.

  The ride summary is app state of the plugin `ride-summary`, derived from the ride's events.

  Background:
    Given the ridrs plugins "activity-session, recording-session, metric-power, metric-heart-rate, metric-cadence, ride-summary, ui-main-screen, ui-activity-screen, ui-debriefing, ui-settings, ui-devices, ui-workout-chart, ui-route-profile, ui-area-me, profile-local" together with a test device plugin "test-device"
    And the athlete profile on this device holds an FTP of 200 W and an LTHR of 160 bpm

  Scenario: The ride goes on while the ride menu is open
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers power 150 W every 1 s and heart rate 140 bpm every 1 s for 20 seconds
    And I press "Menu"
    Then the "debriefing" screen is shown in a dialog over the "activity" screen
    And the debriefing shows "Ride menu"
    And the debriefing shows "Your ride is running."
    And the latest "activity.state-changed" event has the state "running"
    And the debriefing offers "Back to ride" and "Finish ride"
    And the debriefing offers no "Continue ride"
    And the focus is on "Back to ride"
    And the ride menu shows the time "0:20"
    When "test-device" delivered power 150 W every 1 s and heart rate 140 bpm every 1 s for 20 more seconds
    Then the latest "activity.state-changed" event has the state "running"
    And the ride menu shows the time "0:40"
    And the focus is on "Back to ride"

  Scenario: Back to ride sits at the foot of the controls, above Finish ride
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    Then the focus is on "Back to ride"
    When I press the arrow key "Up"
    Then the focus is on "Settings"
    When I press the arrow key "Down"
    Then the focus is on "Back to ride"
    When I press the arrow key "Down"
    Then the focus is on "Finish ride"
    When I press the arrow key "Up"
    Then the focus is on "Back to ride"

  Scenario: The ride menu shows the stats and the chart of the ride so far
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers power 150 W every 1 s and heart rate 140 bpm every 1 s for 60 seconds
    And I press "Menu"
    Then the ride menu shows the power "150 W" and the heart rate "140 bpm"
    And the ride stats show:
      | stat         | value   |
      | Avg. power   | 150 W   |
      | NP           | 150 W   |
      | IF           | 0.75    |
      | TSS          | 1       |
      | Energy       | 9 kcal  |
      | Avg. cadence | –       |
    And the ride performance chart draws "power" and "heart rate"
    And the ride performance chart draws no "target power"

  Scenario: Without a heart rate sensor the heart rate distribution says so instead of showing bars
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers only power 150 W every 1 s for 20 seconds
    And I press "Menu"
    Then the heart rate distribution says "No heart rate data yet"
    And the ride menu shows the power "150 W" and the heart rate "–"
    And the ride performance chart draws "power"
    And the ride performance chart draws no "heart rate"

  Scenario: The power and heart rate distributions show the time at each value over the athlete's zones
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers power 160 W every 1 s and heart rate 140 bpm every 1 s for 60 seconds
    And I press "Menu"
    Then the power distribution shows the zone bands "Z1, Z2, Z3, Z4, Z5, Z6, Z7"
    And the power distribution's band "Z2" spans 110 to 150
    And the power distribution's band "Z3" spans 150 to 180
    And the power distribution shows the maximum "160 W" and the average "160 W"
    And the power distribution has all its time in the bar "160–164 W" of "Z3"
    And the heart rate distribution shows the zone bands "Z1, Z2, Z3, Z4, Z5, Z6, Z7"
    And the heart rate distribution shows the maximum "140 bpm" and the average "140 bpm"
    And the heart rate distribution has all its time in the bar "140–141 bpm" of "Z2"
    When "test-device" delivered power 200 W every 1 s and heart rate 140 bpm every 1 s for 60 more seconds
    Then the power distribution shows the maximum "200 W" and the average "180 W"
    And the power distribution has time in the bars "160–164 W" of "Z3" and "200–204 W" of "Z4"

  Scenario: The workout and the route are cards that open their choice, with empty states
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    Then the debriefing shows "No workout"
    And the debriefing shows "Free ride"
    And the debriefing offers neither "Load workout", "Change workout" nor "Change route"
    When I press "Workout"
    Then the debriefing shows "Choose a workout"
    When I press Back
    Then the focus is on "Workout"
    And the latest "activity.state-changed" event has the state "running"

  Scenario: Devices and Settings return to the ride menu with the focus where it was
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Devices"
    Then the "setup" screen is shown in a dialog over the "activity" screen
    And the latest "activity.state-changed" event has the state "running"
    When I press Back
    Then the "debriefing" screen is shown in a dialog over the "activity" screen
    And the focus is on "Devices"
    When I press "Settings"
    And I press Back
    Then the focus is on "Settings"
    And the latest "activity.state-changed" event has the state "running"
