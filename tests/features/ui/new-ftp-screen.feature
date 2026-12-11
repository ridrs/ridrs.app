@ui @training @fake-timers
Feature: A new FTP is celebrated at the finish and adopted with one key
  When a ride's ramp test or its best sustained power beats the FTP the ride was ridden with
  (ADR 0172), the debriefing opens on a screen of its own before the summary: the old and the new
  FTP, the gain in watts and per cent, W/kg and how it was measured, with a line that fits the gain.
  Adopt has the focus: Enter writes the new FTP into the chosen athlete profile. "Keep" and Back
  leave the profile as it was. Either way the debriefing follows, and the screen does not come
  again for that ride.

  Background:
    Given the ridrs plugins "activity-session, recording-session, metric-power, metric-heart-rate, metric-cadence, ride-summary, ftp-detection, ui-main-screen, ui-activity-screen, ui-debriefing, ui-settings, ui-devices, ui-workout-chart, ui-route-profile, ui-area-me, profile-local" together with a test device plugin "test-device"
    And the athlete profile on this device holds an FTP of 245 W and a weight of 70 kg

  Scenario: Adopting the FTP of the best 20 minutes
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers only power 276 W every 1 s for 1210 seconds
    And I press "Menu"
    And I press "Finish ride"
    Then the new FTP screen shows "245 W" → "262 W", "+17 W · +6.9 %" and "3.74 W/kg"
    And the new FTP screen says "A big step up. Your training is paying off."
    And the new FTP screen says "Best 20 min · 276 W"
    And the focus is on "Adopt"
    When I press Enter
    Then the athlete profile on this device keeps the FTP "262" and the weight "70"
    And the debriefing shows "Ride finished"
    And the new FTP screen is not shown

  Scenario: Back keeps the FTP
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers only power 276 W every 1 s for 1210 seconds
    And I press "Menu"
    And I press "Finish ride"
    Then the focus is on "Adopt"
    When I press Back
    Then the new FTP screen is not shown
    And the athlete profile on this device keeps the FTP "245" and the weight "70"

  Scenario: A ride below the FTP goes straight to the debriefing
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I start a free ride
    And "test-device" delivers only power 200 W every 1 s for 1210 seconds
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing shows "Ride finished"
    And the new FTP screen is not shown
