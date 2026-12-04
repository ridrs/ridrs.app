@ui @training
Feature: The Me page as a performance profile dashboard
  The Me dialog uses the studio frame (ADR 0132), narrow on the overview, without an avatar, personal name or sidebar.
  It is read only (ADR 0142): the performance values in one row without a heading (the FTP large, W/kg beside it,
  weight, LTHR and maximum heart rate beside them, no rating of the rider's level), then the
  sections Power zones and Heart rate zones (each with the ride's dial and the zones as a table).
  The one Edit in the header opens the editor of all values, a
  page of its own with Reset, Cancel and Save changes at its foot. Me shows no ride statistics
  (ADR 0141). The header names the profile's one data source and its state in an oval that opens Data &
  connections in the settings, where the services are connected (ADR 0140).

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, history-ridrs, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, profile-local, planner-intervals-icu, ui-training-plan, planner-strava, ui-strava, ui-next-ride" together with the simulated intervals.icu and Strava
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"

  Scenario: Me opens in a narrow dialog without an avatar, personal name in the header, or Activities placeholder
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the "me" screen is shown in a dialog over the "main" screen
    And the Me dialog uses the narrow frame and shows no avatar or personal name in the profile header
    And the screen shows the heading "Me"
    And the screen is marked as a preview
    And the page shows no "Your profile and your zones."
    And the page shows no "Activities"

  Scenario: Me shows no ride statistics, even with rides done
    Given intervals.icu has done:
      | date       | type        | name        | duration | load |
      | 2026-11-01 | Ride        | Endurance   | 90m      | 80   |
      | 2026-11-03 | VirtualRide | Sweet Spot  | 1h       | 75   |
    And the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the FTP reads "250 W"
    And the page shows no "Ride overview"
    And the page shows no "Total rides"
    And the page shows no "Riding time"

  Scenario: Performance shows FTP, W/kg, weight, LTHR and max HR, read only, and Edit changes them
    Given the athlete profile on this device holds an FTP of 270 W, an LTHR of 170 bpm and a maximum heart rate of 190 bpm
    And the host has started
    And the rider changes the weight in the athlete profile on this device to 75 kg
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the FTP reads "270 W"
    And the weight reads "75.0 kg"
    And the LTHR reads "170 bpm"
    And the maximum heart rate reads "190 bpm"
    And the W/kg ratio reads "3.60 W/kg"
    And the page offers no FTP field
    And the page offers no "Save changes" button
    When I press "Edit profile"
    Then the page offers a "Back to Me" button
    And the page offers a "Reset to saved values" button
    And the page offers a "Cancel" button
    When I step the FTP up
    Then the FTP reads "275 W"
    And the W/kg ratio reads "3.67 W/kg"
    And the page says "W/kg is calculated again."
    When I press "Save changes"
    Then the "me" screen is shown
    And the FTP reads "275 W"
    And the W/kg ratio reads "3.67 W/kg"

  Scenario: The zones of intervals.icu are shown on one scale each, and edited in the editor
    Given intervals.icu keeps the Ride zones:
      | field            | values                                                                                       |
      | power_zones      | 55, 75, 90, 105, 120, 150, 999                                                               |
      | power_zone_names | Active Recovery, Endurance, Tempo, Threshold, VO2 Max, Anaerobic Capacity, Neuromuscular Power |
      | hr_zones         | 138, 151, 160, 170, 175, 180, 190                                                            |
      | hr_zone_names    | Recovery, Aerobic, Tempo, Threshold, VO2 Max, Anaerobic, Sprint                              |
    And the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the power zones end at "137, 187, 225, 262, 300, 375"
    And the heart rate zones end at "138, 151, 160, 170, 175, 180"
    And the LTHR on Me reads "165 bpm"
    When I press "Edit profile"
    Then the "me" screen is shown
    And the power zone model is "Custom zones", "Custom"
    And the page says "FTP 250 W"
    And power zone 1 reads "Active Recovery" and "up to 137 W"
    And the last power zone reads "Neuromuscular Power" and "from 376 W"
    And the button "Save changes" is disabled
    When I set the bound of power zone 3 to "230"
    Then the page says "Not saved yet."
    And the button "Save changes" is enabled
    When I press "Save changes"
    Then intervals.icu received 1 requests "PUT /api/v1/athlete/0/sport-settings/Ride"
    And the power zones end at "137, 187, 230, 262, 300, 375"

  Scenario: The header names the one data source of the profile, and the whole oval opens Data & connections
    Given the secret store holds valid Strava tokens
    And the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the Me header shows the data source "intervals.icu" as "Connected"
    And the page shows no "Strava"
    And the page shows no "Connected services"
    And the page shows no "Manage connections"
    And the page shows no "sync"
    And the page offers a "Data & connections" button
    And the data source in the Me header is one button with no mark and one dot
    When I press "Data & connections"
    Then the "settings-connections" screen is shown in a dialog over the "main" screen
    And the tab "Data & connections" is selected
    And Data & connections shows "Strava · Connected as Alex Rider"
    And Data & connections shows "intervals.icu · Connected as Alex Rider"

  Scenario: The header follows the chosen source, never a fixed service
    Given the secret store holds valid Strava tokens
    And the secret store holds a token for intervals.icu
    And the rider chose the athlete profile of "strava"
    And the host has started
    And the athlete profile of "strava" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the Me header shows the data source "Strava" as "Connected"
    And the page shows no "intervals.icu"

  Scenario: Without an account the header shows the profile on this device
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the Me header shows the data source "ridrs (this device)" as "Local"

  Scenario: The redesigned Me dashboard speaks German
    Given the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    And I press "Profil"
    Then the screen shows the heading "Ich"
    And the page says "Leistungszonen"
    And the page says "Herzfrequenzzonen"
    And the page offers a "Profil bearbeiten" button
    And the page offers a "Daten & Verbindungen" button
    And the Me header shows the data source "ridrs (dieses Gerät)" as "Lokal"
    When I press "Profil bearbeiten"
    Then the page offers the FTP field
    And the page offers a "Änderungen speichern" button
