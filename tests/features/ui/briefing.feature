@ui @training
Feature: The briefing before every ride
  Every ride starts through the briefing (structured-workouts.md, section 11). It asks only for
  what the way in has not fixed: a route's "Go" fixes the route and asks for the workout (or none:
  a free ride on that route); a workout's "Ride" and the next workout fix the workout and ask for
  the route (or a free ride without one). Today has no start of its own (ADR 0125). It shows a preview (route profile above workout chart), a summary and a hint when the trainer
  is disconnected. It remembers the last choice, and starts the ride with the workout
  resolved with the athlete profile of now. The briefing is on the ride path: arrows, Enter and
  Back alone (AGENTS.md rule 12).

  Here intervals.icu, the browser and the secret store are simulated; the routes and the paired
  devices are fixtures. It is Wednesday 4 November 2026.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-route-profile, ui-workout-chart, ui-garage, ui-devices, ui-area-ride, ui-route-profile, ui-landscape-demo, ui-area-training, library-ridrs, ui-area-me, ui-settings, profile-local, planner-intervals-icu, ui-training-plan, ui-workout-details, ui-next-ride" together with the simulated intervals.icu
    And the briefing fixture routes are installed
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the secret store holds a token for intervals.icu

  Scenario: Back leaves the briefing without a ride
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    Then the "briefing" screen is shown
    When I press Back
    Then the "main" screen is shown
    And 0 rides were requested

  Scenario: With the keyboard alone a route and a workout are chosen and the ride starts with them
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Short loop"
    And I press Enter
    And I move the focus to "Go"
    And I press Enter
    Then the briefing asks for the workout
    And the focus is on "No workout"
    When I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press Enter
    Then the briefing shows the route "Short loop"
    And the briefing shows the workout "Sweet Spot 3×12"
    And the focus is on "Start Ride"
    When I press Enter
    Then 1 ride was requested
    And the latest ride request names the route "short-loop"
    And the latest ride request carries the workout "Sweet Spot 3×12"
    And the latest ride request names no planned entry
    And the latest ride request has a step of 225 W

  Scenario: Enter, Enter starts the usual ride
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Short loop"
    And I press Enter
    And I move the focus to "Go"
    And I press Enter
    And I move the focus to "No workout"
    And I press Enter
    And I press Enter
    And I press Enter
    And I press Back
    Then the "main" screen is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    Then the briefing does not ask for the workout
    And the focus is on "Start Ride"
    When I press Enter
    Then 2 rides were requested
    And the two ride requests ask for the same ride

  Scenario: A workout without a route starts as a free ride
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I move the focus to "Free ride"
    And I press Enter
    And I press Enter
    And I press Enter
    Then 1 ride was requested
    And the latest ride request names no route
    And the latest ride request carries the workout "Sweet Spot 3×12"

  Scenario: The next workout fixes the workout and the ride is matched with its plan
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    Given intervals.icu plans "Sweet Spot 3x12" on "2026-11-04" with the steps:
      | step     | duration | power  |
      | warmup   | 10m      | 50-75% |
      | repeat   | 3x       |        |
      | -        | 12m      | 90%    |
      | -        | 4m       | 55%    |
      | cooldown | 5m       | 60-40% |
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Start next ride"
    And I press Enter
    Then the "briefing" screen is shown
    And the briefing asks for the route
    And the briefing does not ask for the workout
    When I move the focus to "Short loop"
    And I press Enter
    And I press Enter
    Then the briefing shows the workout "Sweet Spot 3x12"
    And the briefing marks the workout as fixed
    When I press Enter
    Then 1 ride was requested
    And the latest ride request carries the workout "Sweet Spot 3x12"
    And the latest ride request names the planned entry of "intervals.icu"
    And the latest ride request has a step of 225 W

  Scenario: A fixed point can be changed
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    Given intervals.icu plans "Sweet Spot 3x12" on "2026-11-04" with the steps:
      | step | duration | power |
      | -    | 12m      | 90%   |
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Start next ride"
    And I press Enter
    And I move the focus to "Free ride"
    And I press Enter
    And I press Enter
    And I move the focus to "Change workout"
    And I press Enter
    Then the briefing asks for the workout
    When I move the focus to "No workout"
    And I press Enter
    And I press Enter
    Then the briefing shows the workout "No workout"

  Scenario: Go on a route fixes the route and asks for the workout
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    Then the "briefing" screen is shown
    And the briefing asks for the workout
    And the briefing does not ask for the route
    When I press "No workout"
    And I press "Confirm"
    Then the briefing shows the route "Short loop"
    And the briefing marks the route as fixed

  Scenario: The details of a library workout offer Ride
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    Then the briefing asks for the route
    When I press "Free ride"
    And I press "Confirm"
    Then the briefing shows the workout "Sweet Spot 3×12"
    And the briefing marks the workout as fixed

  Scenario: The preview draws the route profile above the workout chart
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I move the focus to "Short loop"
    And I press Enter
    And I press Enter
    Then the briefing draws the route profile above the workout chart

  Scenario: The summary gives duration, distance, elevation and difficulty, and nothing else
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I move the focus to "Short loop"
    And I press Enter
    And I press Enter
    Then the briefing shows the numbers:
      | Est. duration | 1 h 3 min |
      | Distance      | 18.0 km   |
      | Elevation     | 120 m     |
      | Difficulty    | Moderate  |
    And the briefing shows nothing below the summary

  Scenario: Changing the route changes its facts and the summary
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    Then the briefing shows the numbers:
      | Est. duration | 35 min  |
      | Distance      | 18.0 km |
      | Elevation     | 120 m   |
      | Difficulty    | Easy    |
    When I press "Change route"
    And I press "Long coast"
    And I press "Confirm"
    Then the briefing shows the numbers:
      | Est. duration | 1 h 30 min |
      | Distance      | 60.0 km    |
      | Elevation     | 120 m      |
      | Difficulty    | Moderate   |

  Scenario: A selection counts only once it is confirmed
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    Then the "Confirm" button of the briefing is disabled
    When I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    Then the selection marks "Short loop"
    And the focus is on "Short loop"
    When I press "Long coast"
    Then the selection marks "Long coast"
    When I press "Cancel"
    Then the briefing shows the route "Short loop"
    And the focus is on "Change route"
    When I press "Change route"
    Then the selection marks "Short loop"
    When I press "Long coast"
    And I press Back
    Then the briefing shows the route "Short loop"
    When I press "Change route"
    And I double-click "Long coast" in the selection
    Then the briefing shows the route "Long coast"

  Scenario: A selection is searched and keeps what is selected
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I search the selection for "COAST"
    Then the selection offers "Long coast"
    When I press "Confirm"
    Then the briefing shows the route "Short loop"
    When I press "Change route"
    And I search the selection for "nowhere"
    Then the briefing says "Nothing matches"

  Scenario: Enter on what is selected already moves on to Confirm
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    Then the focus is on "Short loop"
    When I press Enter
    Then the focus is on "Confirm"
    When I search the selection for "loop"
    And I move the focus to "Short loop"
    And I search the selection for "short"
    Then the focus is on "Short loop"

  Scenario: The second click of a double click never reaches what the first one brought
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I double-click "Confirm" and the second click hits "Start Ride"
    Then 0 rides were requested
    When I double-click "Change route" and the second click hits "Long coast"
    Then the briefing asks for the route
    And the selection marks "Short loop"
    When I double-click "Cancel" and the second click hits "Back"
    Then the "briefing" screen is shown
    And the briefing shows the route "Short loop"

  Scenario: The qualities of a download belong to their route and never hold up Cancel
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I press "All"
    And I press "Not here yet"
    And I press "Confirm"
    And I press "Download route"
    Then the briefing offers the qualities "High, Low"
    When I press "Change route"
    And I press "Cancel"
    Then the briefing shows the route "Not here yet"
    When I press "Change route"
    And I press "All"
    And I press "Not here either"
    And I press "Confirm"
    Then the briefing shows the route "Not here either"
    And the page offers a "Download route" button

  Scenario: The routes open filtered to those on this device, and All shows the rest
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    Then the selection offers "Free ride, Demo course, Long coast, Short loop, Trainer test course"
    When I press "All"
    Then the selection offers "Free ride, Demo course, Long coast, Not here either, Not here yet, Short loop, Trainer test course"

  Scenario: The briefing is a dialog and the menu behind it is out of reach
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    Then the briefing is a dialog over an inert menu
    When I press "Close"
    Then the "main" screen is shown
    And 0 rides were requested

  Scenario: The workout is removed at once and the route stays
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I press "Short loop"
    And I press "Confirm"
    And I move the focus to "Remove workout"
    And I press Enter
    Then the briefing shows the workout "No workout"
    And the briefing does not ask for the workout
    And the briefing shows the route "Short loop"
    And the page offers no "Remove workout" button
    And the focus is on "Change workout"
    And the briefing shows the numbers:
      | Est. duration | 35 min  |
      | Distance      | 18.0 km |
      | Elevation     | 120 m   |
      | Difficulty    | Easy    |
    When I press Enter
    Then the briefing asks for the workout
    And the selection marks "No workout"

  Scenario: The briefing footer offers only the missing trainer connection between Back and Start
    Given a test device plugin "test-device"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    Then the briefing footer contains only:
      | Back | Trainer not connected | Connect | Start Ride |
    When I move the focus to "Connect trainer"
    And I press Enter
    Then the "setup" screen is shown in a dialog over the "briefing" screen
    When "test-device" reports its "trainer" "KICKR CORE" as "connected"
    And I press Back
    Then the "briefing" screen is shown
    And the briefing shows the route "Short loop"
    And the briefing footer contains only:
      | Back | Start Ride |
    When "test-device" reports its "trainer" "KICKR CORE" as "disconnected"
    Then the briefing footer contains only:
      | Back | Trainer not connected | Connect | Start Ride |

  Scenario: A route that is not on this device blocks the start and says so
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I press "All"
    And I move the focus to "Not here yet"
    And I press Enter
    And I press Enter
    Then the briefing says "The route is not on this device yet"
    And the briefing offers the download in the route panel
    And the briefing footer contains only:
      | Back | Trainer not connected | Connect | Start Ride |
    And the start button of the briefing is disabled

  Scenario: A route offered in several qualities asks which before its download
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I press "All"
    And I move the focus to "Not here yet"
    And I press Enter
    And I press Enter
    And I press "Download route"
    Then the briefing offers the qualities "High, Low"
    And the focus is on "High"
    When I press "Low"
    Then the route offer "fixture-briefing/not-here" is downloading 200000000 bytes

  Scenario: A workout in % FTP without an FTP is explained and not started
    Given the rider chose the athlete profile of "ridrs"
    Given intervals.icu plans "Sweet Spot 3x12" on "2026-11-04" with the steps:
      | step | duration | power |
      | -    | 12m      | 90%   |
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I move the focus to "Start next ride"
    And I press Enter
    And I move the focus to "Free ride"
    And I press Enter
    And I press Enter
    And I press Enter
    Then the briefing says "your profile has no FTP yet"
    And 0 rides were requested

  Scenario: The briefing speaks German
    Given the rider speaks German
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Sweet Spot 3×12 fahren"
    Then the briefing says "Vor der Fahrt"
    And the page offers a "Zurück" button
    When I press "Freie Fahrt"
    And I press "Bestätigen"
    Then the briefing footer contains only:
      | Zurück | Trainer nicht verbunden | Verbinden | Fahrt starten |
    And the page offers a "Trainer verbinden" button

  Scenario: A connected trainer leaves the briefing footer empty between Back and Start
    Given the briefing fixture devices are installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Training"
    And I move the focus to "Sweet Spot 3×12"
    And I press Enter
    And I press "Ride Sweet Spot 3×12"
    And I press "Free ride"
    And I press "Confirm"
    Then the briefing footer contains only:
      | Back | Start Ride |
    And the page offers no "Connect trainer" button
    When I press "Change route"
    And I press "Short loop"
    And I press "Confirm"
    Then the briefing footer contains only:
      | Back | Start Ride |

  Scenario: Find a route by two parts of its name and clear the search
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I search the selection for "coast long"
    Then the selection offers "Long coast"
    When I press "Clear search"
    Then the selection marks "Short loop"
    And the focus is on "Search routes"

  @route-renderer
  Scenario: A video route changes its renderer while the briefing is open
    Given the host has started
    And the briefing source offers "Short loop" as a video with "ui-world-video/landscape"
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    Then the briefing shows the route "Short loop"
    When the briefing source offers "Short loop" as a video with "other-renderer/landscape"
    Then the briefing shows the route "Short loop"
    When I press "Start Ride"
    Then eventually the ride was requested in the world "other-renderer/landscape" on the route "fixture-briefing/short-loop"
