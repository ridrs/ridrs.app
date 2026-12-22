@ui
Feature: Set up the ride HUD
  Background:
    Given the ridrs plugins "activity-session, metric-power, metric-cadence, metric-heart-rate, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-activity-screen, ui-debriefing, ride-summary, ui-hud-gauges, ui-widget-workout, ui-widget-ftp-estimate, profile-local" together with a test device plugin "test-device"
    And the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the route box fixture route is installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I open the tab "HUD"

  Scenario: HUD editing keeps the settings menu and the controls in its tab panel
    Then the HUD controls share the settings panel beside the menu
    When I click the sample HUD element "gauge-power"
    Then the HUD controls share the settings panel beside the menu
    When I open the tab "General"
    Then the HUD preview is gone

  Scenario: The centred settings frame keeps its size throughout HUD editing
    Then the settings ask for the fixed dialog size
    When I press "Edit Top centre"
    And I press "Add metric"
    And I press "Add metric"
    Then the settings ask for the fixed dialog size
    When I press "Edit Power"
    Then the settings ask for the fixed dialog size
    When I press "Done"
    Then the settings ask for the fixed dialog size

  Scenario: The sample surrounds the editor and leaves with the HUD tab
    Then the HUD preview fills the main backdrop outside the settings frame
    When I click the sample HUD element "gauge-power"
    Then the HUD editor "Power" is open
    When I click the sample HUD element "route-map"
    Then the HUD editor "Route" is open
    When I press "Done"
    Then the HUD tab has focus
    When I open the tab "General"
    Then the "General" settings tab is still selected
    And the settings ask for the fixed dialog size
    And the HUD preview is gone
    When I open the tab "Controller"
    And I open the tab "HUD"
    Then the "HUD" settings tab is still selected
    When I open the tab "Controller"
    Then the "Controller" settings tab is still selected
    And the HUD preview is gone

  Scenario: The sample also surrounds settings during a ride
    When I press Back
    And I start a free ride
    And I press "Menu"
    And I press "Settings"
    And I open the tab "HUD"
    Then the HUD controls share the settings panel beside the menu
    And the HUD preview fills the activity backdrop outside the settings frame
    And the settings ask for the fixed dialog size
    When I click the sample HUD element "widget-workout"
    Then the HUD editor "Workout steps" is open
    When I press Back
    Then the HUD preview is gone

  Scenario: The three choices, scale windows and markers reach the next ride even after restart
    When I press "Edit Top centre"
    And I choose "speed" for the HUD field "Left"
    And I choose "power" for the HUD field "Middle"
    And I choose "cadence" for the HUD field "Right"
    And I press "Edit Power"
    And I set the HUD scale "Power" from 100 to 400
    And I press "Edit Cadence"
    And I set the HUD scale "Cadence" from 60 to 120
    And I press "Edit Heart rate"
    And I set the HUD scale "Heart rate" from 90 to 180
    And I press "Edit Power"
    And I press "Red FTP marker"
    And I press "Average marker"
    Then the HUD dial "power" spans 100 to 400
    And the power gauge marks no FTP
    When ridrs restarted
    And I reload the UI
    And I start a free ride
    And the physics reports step 372350 at a speed of 8.5 m/s after 12340 m
    And "test-device" publishes a power measurement of 480 W from device "trainer-1"
    And "test-device" publishes a cadence measurement of 92 rpm from device "trainer-1"
    Then the HUD fields read "30.6 km/h, 480 W, 92 rpm" in order
    And the HUD dial "power" spans 100 to 400
    And the HUD dial "cadence" spans 60 to 120
    And the HUD dial "heart-rate" spans 90 to 180
    And the power gauge shows "480" "W"
    And the power gauge marks no FTP
    And the power gauge marks no average on its scale
    And the power gauge shows the average "480"
    When "test-device" publishes a heart-rate measurement of 150 bpm from device "hrm-1"
    Then the heart-rate gauge marks its average at 150 on its scale

  Scenario: Invalid bounds keep the previous window and reset restores the automatic scales
    When I press "Edit Cadence"
    And I set the HUD scale "Cadence" from 50 to 110
    And I set the HUD scale "Cadence" from 50 to 40
    Then the HUD explains the invalid scale
    And the HUD dial "cadence" spans 50 to 110
    When I press "Reset HUD"
    Then the HUD dial "cadence" spans 0 to 150
    And the power gauge marks the FTP at 250 on its scale

  Scenario: A flat list has no repeat headers and can omit the countdown and progress ring
    When I press "Edit Workout steps"
    And I press "All steps"
    And I press "3-2-1 countdown"
    And I press "Edit Top centre"
    And I press "Step progress ring"
    And I press Back
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 5 of the workout
    And 237 seconds go by
    Then the HUD shows ten individual steps without a progress ring
    And the workout HUD counts nothing down
    And the workout HUD shows the current step "0:03 288 W" on one line

  Scenario: Two levels track the current round and remaining time in both blocks
    When I press "Edit Workout steps"
    And I press "Two levels"
    And I press Back
    And a ride with the nested workout "Over-Under & Micro-Bursts" starts for an athlete with an FTP of 250 W
    And the workout player reports step 15 of the workout
    And 8 seconds go by
    Then the HUD has active repeat headers "2:42 2/2, 0:42 3/4" in order
    And the workout HUD shows the current step "0:12 350 W" on one line

  Scenario: The FTP can stay visible together with the workout target
    When I press "Edit Power"
    And I press "Keep FTP visible during intervals"
    And I press Back
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    And the workout player reports step 1 of the workout
    Then the power gauge marks the target at 288 on its scale
    And the power gauge marks the FTP at 250 on its scale

  Scenario: Choosing a metric already displayed swaps positions and missing readings stay blank
    When I press "Edit Top centre"
    And I choose "distance" for the HUD field "Left"
    And I choose "percentFtp" for the HUD field "Right"
    And I press Back
    And I start a free ride
    And the physics reports step 7500 at a speed of 5 m/s after 300 m, rolling since step 1500
    Then the HUD fields read "0.30 km, 1:00, – %" in order
    When "test-device" publishes a power measurement of 200 W from device "trainer-1"
    Then the HUD fields read "0.30 km, 1:00, 80 %" in order

  Scenario: Changing the HUD during a ride keeps the ride running and its average intact
    When I press Back
    And I start a free ride
    And "test-device" publishes a power measurement of 200 W from device "trainer-1"
    Then the power gauge shows the average "200"
    When I press "Menu"
    And I press "Settings"
    And I open the tab "HUD"
    And I press "Edit Top centre"
    And I choose "power" for the HUD field "Left"
    And I press "Edit Power"
    And I set the HUD scale "Power" from 120 to 360
    And I press Back
    And I press "Back to ride"
    And the physics reports step 7500 at a speed of 5 m/s after 300 m, rolling since step 1500
    And 1 second goes by
    And "test-device" publishes a power measurement of 240 W from device "trainer-1"
    Then the latest "activity.state-changed" event has the state "running"
    And the HUD fields read "240 W, 0.30 km, 18.0 km/h" in order
    And the HUD dial "power" spans 120 to 360
    And the power gauge shows the average "220"

  Scenario: The sample ride shows the whole cockpit and follows the workout settings
    Then the HUD preview contains the workout, central metrics, route and all three dials
    And the route profile shows the distance "18.0 / 30.0 km"
    When I press "Edit Workout steps"
    And I press "Two levels"
    Then the HUD preview shows two nested repeats and the countdown
    When I press "3-2-1 countdown"
    And I press "Edit Top centre"
    And I press "Step progress ring"
    Then the HUD preview omits the ring and countdown

  Scenario: Heart rate can mark LTHR while keeping the average text without its triangle
    When I press "Edit Heart rate"
    And I press "Red LTHR marker"
    And I press "Average marker"
    Then the heart rate dial marks LTHR at 170
    And the heart-rate gauge marks no average on its scale
    And the heart-rate gauge shows the average "137"
    And the power gauge marks its average at 180 on its scale
    When I press Back
    And I start a free ride
    And "test-device" publishes a heart-rate measurement of 150 bpm from device "hrm-1"
    Then the heart rate dial marks LTHR at 170
    And the heart-rate gauge marks no average on its scale
    And the heart-rate gauge shows the average "150"

  Scenario: The route readout and five distinct metrics survive restart
    When I press "Edit Route"
    And I select the HUD route distance "ridden-total"
    Then the route profile shows the distance "12.0 / 30.0 km"
    When I press "Edit Top centre"
    And I press "Add metric"
    And I press "Add metric"
    And I choose "cadence" for the HUD field "Fourth"
    And I choose "power" for the HUD field "Fifth"
    Then the HUD fields read "24:00, 12.00 km, 30.0 km/h, 92 rpm, 205 W" in order
    When ridrs restarted
    And I reload the UI
    And "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    And the physics reports step 7500 at a speed of 5 m/s after 300 m, rolling since step 1500
    Then the HUD fields read "1:00, 0.30 km, 18.0 km/h, – rpm, – W" in order
    And the route profile shows the distance "0.3 / 1.2 km"

  Scenario: Removing extra HUD metrics preserves the original three
    When I press "Edit Top centre"
    And I press "Add metric"
    And I press "Add metric"
    Then the HUD offers no button "Add metric"
    And the HUD offers no button "Remove last metric"
    When I press "Remove Heart rate"
    Then the HUD fields read "24:00, 12.00 km, 30.0 km/h, 205 W" in order
    When I press "Remove Power"
    Then the HUD offers no button "Remove last metric"
    And the HUD fields read "24:00, 12.00 km, 30.0 km/h" in order
    And the top HUD positions are "time, distance, speed, empty, empty"
    When I press "Remove empty position"
    Then the top HUD positions are "time, distance, speed, empty"
    When I press "Remove empty position"
    Then the top HUD positions are "time, distance, speed"

  Scenario: Removing individual HUD metrics keeps the remaining order across restarts
    When I press "Edit Top centre"
    And I press "Add metric"
    And I press "Add metric"
    And I press "Remove Distance"
    Then the HUD fields read "24:00, 30.0 km/h, 205 W, 146 bpm" in order
    When I press "Remove Time"
    Then the HUD fields read "30.0 km/h, 205 W, 146 bpm" in order
    And the top HUD positions are "empty, empty, speed, power, heartRate"
    When ridrs restarted
    And I reload the UI
    And I press "Settings"
    And I open the tab "HUD"
    Then the HUD fields read "30.0 km/h, 205 W, 146 bpm" in order
    And the top HUD positions are "empty, empty, speed, power, heartRate"
    When I press "Edit Top centre"
    And I press "Remove Speed"
    Then the top HUD positions are "empty, empty, empty, power, heartRate"

  Scenario: Clearing any top position keeps the other readings in place during a ride
    When I press "Edit Top centre"
    And I press "Remove Distance"
    Then the top HUD positions are "time, empty, speed"
    And the HUD fields read "24:00, 30.0 km/h" in order
    When I press "Remove Time"
    Then the top HUD positions are "empty, empty, speed"
    When ridrs restarted
    And I reload the UI
    And I start a free ride
    And the physics reports step 7500 at a speed of 5 m/s after 300 m, rolling since step 1500
    Then the top HUD positions are "empty, empty, speed"
    And the HUD fields read "18.0 km/h" in order

  Scenario: An entirely empty top row keeps its progress ring and can be filled again
    When I press "Edit Top centre"
    And I press "Remove Speed"
    And I press "Remove Distance"
    And I press "Remove Time"
    Then the top HUD metric row is hidden
    And the HUD editor has 3 empty positions
    And the HUD preview contains the workout, central metrics, route and all three dials
    When ridrs restarted
    And I reload the UI
    And I press "Settings"
    And I open the tab "HUD"
    Then the top HUD metric row is hidden
    When I press "Edit Top centre"
    Then the HUD editor has 3 empty positions
    When I choose "heartRate" for the HUD field "Middle"
    Then the top HUD positions are "empty, heartRate, empty"
    When I press "Add metric"
    Then the top HUD positions are "time, heartRate, empty"
    When I press "Reset HUD"
    Then the top HUD positions are "time, distance, speed"

  Scenario: Clearing all five readings hides the metric row in a free ride
    When I press "Edit Top centre"
    And I press "Add metric"
    And I press "Add metric"
    And I press "Remove Heart rate"
    And I press "Remove Speed"
    And I press "Remove Time"
    And I press "Remove Power"
    And I press "Remove Distance"
    Then the top HUD metric row is hidden
    And the HUD editor has 5 empty positions
    When I press Back
    And I start a free ride
    Then the top HUD metric row is hidden

  Scenario: A metric can move into a blank position without duplicating it
    When I press "Edit Top centre"
    And I press "Remove Distance"
    And I choose "speed" for the HUD field "Middle"
    Then the top HUD positions are "time, speed, empty"
    When I choose "power" for the HUD field "Right"
    Then the top HUD positions are "time, speed, power"
    When I press Back
    And I start a free ride
    Then the top HUD positions are "time, speed, power"

  Scenario: Quick successive choices never bring an older choice back
    When I press "Edit Top centre"
    Then choosing "power", "cadence" and "elevation" in quick succession for the HUD field "Left" settles on the last one, 10 times over

  Scenario: Route distance can stand alone or be hidden without losing the map
    When I press "Edit Route"
    And I select the HUD route distance "ridden"
    Then the route profile shows the distance "12.0 km"
    When I select the HUD route distance "remaining"
    Then the route profile shows the distance "18.0 km"
    When I select the HUD route distance "total"
    Then the route profile shows the distance "30.0 km"
    When I select the HUD route distance "hidden"
    Then the HUD map and profile have no distance readout
    When I press "Reset HUD"
    Then the route profile shows the distance "18.0 / 30.0 km"

  Scenario: LTHR outside the visible range has no marker
    Then the heart rate dial has no LTHR marker
    When I press "Edit Heart rate"
    And I press "Red LTHR marker"
    Then the heart rate dial marks LTHR at 170
    When I set the HUD scale "Heart rate" from 90 to 160
    Then the heart rate dial has no LTHR marker

  Scenario: A previous HUD document keeps the rider's scales and metrics
    When the saved HUD predates route and LTHR settings
    And ridrs restarted
    And I reload the UI
    And I press "Settings"
    And I open the tab "HUD"
    Then the HUD dial "cadence" spans 70 to 115
    And the HUD fields read "92 rpm, 24:00, 205 W" in order
    And the route profile shows the distance "18.0 / 30.0 km"
    And the heart rate dial has no LTHR marker
    And the power gauge marks its average at 180 on its scale
    And the heart-rate gauge marks its average at 137 on its scale

  Scenario: A disabled shared average marker migrates to two independent choices
    When the saved HUD has both average markers disabled together
    And ridrs restarted
    And I reload the UI
    And I press "Settings"
    And I open the tab "HUD"
    Then the HUD dial "cadence" spans 70 to 115
    And the power gauge marks no average on its scale
    And the heart-rate gauge marks no average on its scale
    When I press "Edit Heart rate"
    And I press "Average marker"
    Then the power gauge marks no average on its scale
    And the heart-rate gauge marks its average at 137 on its scale
    When I press "Reset HUD"
    Then the power gauge marks its average at 180 on its scale
    And the heart-rate gauge marks its average at 137 on its scale
