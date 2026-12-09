@ui @training
Feature: The compact debriefing dialog after a finished ride
  Once a ride is finished, the debriefing dialog presents a compact summary without repeating the
  live ride menu's histograms, performance chart or stats table:
  - an editable title field in the header (styled like the workout editor's title input) that names
    both the ride saved on this device and the activities uploaded to connected integrations,
  - a media strip showing the generated data screenshot alongside every screenshot taken during the
    ride, each with its own toggle to save or discard it on this device,
  - a switch per upload integration to enable or skip it for this ride without changing the global
    defaults in Settings,
  - compact peak power efforts (5s, 1m, 5m, 20m) and aerobic decoupling (Pw:Hr), and
  - a full-width dialog footer (like the drivetrain editor's) with Delete on the left and a short
    Save / Save & upload button on the right, with no prose next to it.

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, history-ridrs, metric-power, metric-heart-rate, metric-cadence, ride-summary, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-debriefing, ui-settings, ui-area-training, planner-intervals-icu, ui-training-plan, ui-next-ride, ui-area-me, profile-local" together with the simulated intervals.icu
    And a test device plugin "test-device"
    And the second upload target plugin is installed
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the secret store holds a token for intervals.icu
    And the local time is "2026-11-04 08:00"

  Scenario: Editing the ride title in the header names the local ride and the uploaded activities, with Save & upload and Delete in the dialog footer
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing footer has "Delete" at the start and "Save & upload" at the end
    And the debriefing footer has no text beside "Save & upload"
    And the debriefing ride title is "Ride"
    When I change the debriefing ride title to "Sub-Zero Balcony Spin"
    And I press "Save & upload"
    Then intervals.icu received the ride named "Sub-Zero Balcony Spin"
    And the "main" screen is shown
    When I press "Training"
    Then the calendar day "Wednesday" shows "Sub-Zero Balcony Spin" as done

  Scenario: Toggling integrations in the debriefing applies to this ride only and leaves Settings unchanged
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing upload switch for "Fixture log" is on
    And the debriefing upload switch for "intervals.icu" is on
    When I toggle the debriefing upload switch for "Fixture log"
    Then the debriefing upload switch for "Fixture log" is off
    And the debriefing footer has "Delete" at the start and "Save & upload" at the end
    And the debriefing footer has no text beside "Save & upload"
    When I press "Save & upload"
    Then intervals.icu received 1 upload
    And the second upload target received 0 uploads
    And the "main" screen is shown
    When I press "Settings"
    Then the row "Finished rides" has "Fixture log, intervals.icu" enabled

  Scenario: Turning off all integrations in the debriefing changes the button to Save and saves locally without uploading
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I toggle the debriefing upload switch for "Fixture log"
    And I toggle the debriefing upload switch for "intervals.icu"
    Then the debriefing footer has "Delete" at the start and "Save" at the end
    And the debriefing footer has no text beside "Save"
    When I press "Save"
    Then the "main" screen is shown
    And intervals.icu received 0 uploads
    And the second upload target received 0 uploads
    And the memory storage keeps the ride's recording and FIT file

  Scenario: Ride screenshots and the data screenshot can each be toggled to save or discard
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And 2 screenshots exist for the current ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing shows "3 of 3 to save"
    And the debriefing media strip has no surrounding panel box
    And the debriefing media strip marks "Data screenshot, Screenshot 1, Screenshot 2" to save
    When I toggle saving "Screenshot 1" in the debriefing
    Then the debriefing shows "2 of 3 to save"
    And the debriefing media strip marks "Data screenshot, Screenshot 2" to save
    When I press "Save & upload"
    Then the memory storage keeps the ride's data screenshot
    And the memory storage keeps 1 ride screenshot

  @fake-timers
  Scenario: The debriefing shows peak power efforts without repeating the ride menu's histograms or performance chart
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers power 240 W every 1 s and heart rate 145 bpm every 1 s for 60 seconds
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing peak effort "5s" shows "240 W"
    And the debriefing peak effort "1m" shows "240 W"
    And the debriefing shows neither "Power distribution" nor "Ride performance"
