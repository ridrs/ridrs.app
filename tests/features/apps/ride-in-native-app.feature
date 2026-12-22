@phase-3 @e2e @ui
Feature: Start a ride and see power and cadence
  The native app's composition root puts all real plugins, the in-process UI bridge and the
  shell into one process - here with plugin folders instead of the bundle and a headless DOM
  instead of the WebView.

  Scenario: Riding with a simulated trainer
    Given the plugin directories "plugins, tests/fixtures/plugins/simulated-trainer"
    And the plugin "bridge-connector-tauri" is disabled
    And the plugin "transport-ble-tauri" is disabled
    And the plugin "transport-ble-noble" is disabled
    And the plugin "ui-hud-gauges" is disabled
    And the app stores its files in a fresh temporary data directory
    When I start the ridrs app with these options
    And I start a free ride
    Then the power widget shows "220" "W"
    And the cadence widget shows "92" "rpm"
    When I press "Menu"
    And I press "Finish ride"
    Then the "debriefing" screen is shown
    And the debriefing offers "Save"
    When I press "Save"
    Then the "main" screen is shown
    And eventually a recording file and a FIT file are saved
    When I close the ridrs app
    Then the app reported no lifecycle problems

  Scenario: Riding without any trainer shows honest dashes
    Given the plugin directories "plugins"
    And the plugin "bridge-connector-tauri" is disabled
    And the plugin "transport-ble-noble" is disabled
    And the plugin "ui-hud-gauges" is disabled
    When I start the ridrs app with these options
    And I start a free ride
    Then the power widget is unavailable without a reason
    And the cadence widget is unavailable without a reason
    When I close the ridrs app
    Then the app reported no lifecycle problems

  Scenario: The screen stays awake only while a ride runs
    Given the plugin directories "plugins"
    And the plugin "bridge-connector-tauri" is disabled
    And the plugin "transport-ble-noble" is disabled
    And the plugin "ui-hud-gauges" is disabled
    When I start the ridrs app with these options
    Then the app lets the screen sleep
    When I start a free ride
    Then the app keeps the screen awake
    When I press "Menu"
    Then the app keeps the screen awake
    When I press "Back to ride"
    And I press "Pause"
    Then the app lets the screen sleep

  Scenario: The platform's back button goes back, like Escape
    Given the plugin directories "plugins"
    And the plugin "bridge-connector-tauri" is disabled
    And the plugin "transport-ble-noble" is disabled
    And the plugin "ui-hud-gauges" is disabled
    When I start the ridrs app with these options
    And I open the device setup from the main screen
    And I press the platform's back button
    Then the "main" screen is shown
    When I close the ridrs app
    Then the platform's back button is released
