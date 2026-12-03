@ui @training
Feature: The Me page as a performance profile dashboard
  The Me dialog uses the wide studio frame (ADR 0132) without an avatar, personal name or sidebar.
  Its top row pairs two ride statistics from the merged training history (total rides and total
  riding time; no distance, which the providers' rides do not carry) with the Progress and FTP
  panel (prominent FTP, weight, maximum heart rate and W/kg, no rating of the rider's level).
  Below it, Power zones and Heart rate zones stand side
  by side as compact colour-coded tables until Edit opens their editors. The page ends there: the
  header names the profile's one data source and its state, and a cog opens Data & connections in
  the settings, where the services are connected (ADR 0140).

  Background:
    Given the ridrs plugins "activity-session, recording-session, export-fit, history-ridrs, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, profile-local, planner-intervals-icu, ui-training-plan, planner-strava, ui-strava, ui-next-ride" together with the simulated intervals.icu and Strava
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"

  Scenario: Me opens in a wide dialog without an avatar, personal name in the header, or Activities placeholder
    Given the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the "me" screen is shown in a dialog over the "main" screen
    And the Me dialog uses the wide frame and shows no avatar or personal name in the profile header
    And the screen shows the heading "Me"
    And the screen is marked as a preview
    And the page says "Your profile, your zones and your rides."
    And the page shows no "Activities"

  Scenario: The ride statistics count unique completed rides and sum their riding time, without a distance
    Given intervals.icu has done:
      | date       | type        | name        | duration | load |
      | 2026-11-01 | Ride        | Endurance   | 90m      | 80   |
      | 2026-11-03 | VirtualRide | Sweet Spot  | 1h       | 75   |
    And the secret store holds a token for intervals.icu
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the Me ride statistics show "2" rides and "2.5 h" riding time
    And the Me ride statistics show no distance

  Scenario: Progress and FTP shows FTP, weight, max HR and W/kg, and Edit profile toggles the steppers
    Given the athlete profile on this device holds an FTP of 270 W, an LTHR of 170 bpm and a maximum heart rate of 190 bpm
    And the host has started
    And the rider changes the weight in the athlete profile on this device to 75 kg
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the FTP reads "270 W"
    And the weight reads "75.0 kg"
    And the maximum heart rate reads "190 bpm"
    And the W/kg ratio reads "3.60 W/kg"
    And the page offers no "Raise FTP" button
    When I press "Edit profile"
    Then the button "Edit profile" is on
    And the page offers a "Raise FTP" button
    When I press "Raise FTP"
    And I press "Edit profile"
    Then the button "Edit profile" is off
    And the page offers no "Raise FTP" button
    And the FTP reads "275 W"
    And the W/kg ratio reads "3.67 W/kg"

  Scenario: Power zones and heart rate zones show compact colour-coded rows and open their editors on demand
    Given the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Profile"
    Then the Me zone overview shows no text inputs
    And the power zone overview row 1 reads "1", "Active Recovery" and "up to 138 W" with a zone colour
    And the power zone overview row 7 reads "7", "Neuromuscular Power" and "above 375 W" with a zone colour
    And the heart rate zone overview row 1 reads "1", "Recovery" and "up to 138 bpm" with a zone colour
    And the heart rate zone overview row 2 reads "2", "Aerobic" and "139–151 bpm" with a zone colour
    And the heart rate zone overview row 7 reads "7", "Anaerobic Capacity" and "above 180 bpm" with a zone colour
    When I press "Edit power zones"
    Then the button "Edit power zones" is on
    And power zone 1 reads "Active Recovery", "55" and "up to 138 W"
    When I set the bound of power zone 3 to "92"
    And I press "Edit power zones"
    Then the button "Edit power zones" is off
    And the power zone overview row 3 reads "3", "Tempo" and "up to 230 W" with a zone colour
    And the page says "Not saved yet."
    When I press "Save"
    Then the power zone overview row 3 reads "3", "Tempo" and "up to 230 W" with a zone colour

  Scenario: The header names the one data source of the profile, and its cog opens Data & connections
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
    And the page says "Fahrtenübersicht"
    And the page offers a "Profil bearbeiten" button
    And the page offers a "Leistungszonen bearbeiten" button
    And the page offers a "Herzfrequenzzonen bearbeiten" button
    And the page offers a "Daten & Verbindungen" button
    And the Me header shows the data source "ridrs (dieses Gerät)" as "Lokal"
