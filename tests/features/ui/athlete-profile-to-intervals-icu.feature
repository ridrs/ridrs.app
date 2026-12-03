@ui @training
Feature: The Me area writes the athlete profile to intervals.icu
  With intervals.icu chosen as the source of the athlete profile (ADR 0075), a change of the
  weight in Me is written to today's wellness record, and a change of the FTP or the maximum heart
  rate to the Ride settings, the FTP into the field it was read from: the indoor FTP where one is set, else the FTP. The weight
  of the athlete is never written. A write is refused, never queued: when intervals.icu cannot be
  reached, or the token lacks the scope (403, the rider connects again), the old value stays.

  The Me area collects the changes of a source behind an external API in a draft and sends them
  with one "Save" (ADR 0078); the scenarios press it.

  Here intervals.icu, the browser and the secret store are simulated.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, profile-local, planner-intervals-icu, ui-training-plan, ui-next-ride" together with the simulated intervals.icu
    And a test device plugin "test-device"
    And intervals.icu knows the athlete "Alex Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"
    And the secret store holds a token for intervals.icu
    And the host has started
    And the athlete profile of "intervals.icu" is in use
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: Connecting asks for the scopes of the writes
    When I open Data & connections in the settings
    And I press "Disconnect intervals.icu"
    And I press "Connect intervals.icu" in the settings
    Then the browser was opened at "https://intervals.icu/oauth/authorize" with:
      | scope | SETTINGS:WRITE,CALENDAR:WRITE,WELLNESS:WRITE,LIBRARY:READ,ACTIVITY:WRITE |

  Scenario: A new weight is written to today's wellness record
    When I press "Profile"
    Then the FTP reads "250 W"
    When I press "Edit profile"
    And I press "Raise Weight"
    And I press "Save"
    Then intervals.icu received "PUT /api/v1/athlete/0/wellness/2026-11-04" with the body:
      | weight | 72.5 |
    And the weight reads "72.5 kg"
    And no request changed the athlete of intervals.icu
    And the latest athlete handed to the next ride is from "intervals.icu" with an FTP of 250 W and a weight of 72.5 kg
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the weight reads "72.5 kg"

  Scenario: A new FTP is written to the FTP of the Ride settings
    When I press "Profile"
    Then the FTP reads "250 W"
    When I press "Edit profile"
    And I press "Raise FTP"
    And I press "Save"
    Then intervals.icu received "PUT /api/v1/athlete/0/sport-settings/Ride" with the body:
      | ftp | 255 |
    And the FTP reads "255 W"
    And the latest athlete handed to the next ride is from "intervals.icu" with an FTP of 255 W and a weight of 72 kg

  Scenario: Me shows the maximum heart rate of intervals.icu, and a new one is written to the Ride settings
    When I press "Profile"
    Then the maximum heart rate reads "185 bpm"
    When I press "Edit profile"
    And I press "Raise Max HR"
    And I press "Raise Max HR"
    And I press "Save"
    Then intervals.icu received "PUT /api/v1/athlete/0/sport-settings/Ride" with the body:
      | max_hr | 187 |
    And the maximum heart rate reads "187 bpm"
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the maximum heart rate reads "187 bpm"

  Scenario: Where an indoor FTP is set, it is the one written
    Given intervals.icu keeps an indoor FTP of 240 W
    And the local time is "2026-11-04 10:00"
    And ridrs restarted
    And I reload the UI
    When I press "Profile"
    Then the FTP reads "240 W"
    When I press "Edit profile"
    And I press "Lower FTP"
    And I press "Save"
    Then intervals.icu received "PUT /api/v1/athlete/0/sport-settings/Ride" with the body:
      | indoor_ftp | 235 |
    And the FTP reads "235 W"

  Scenario: A token without the scope is rejected, the rider is asked to connect again
    Given intervals.icu rejects writes with 403
    When I press "Profile"
    Then the FTP reads "250 W"
    When I press "Edit profile"
    And I press "Raise Weight"
    And I press "Save"
    Then the FTP reads "250 W"
    And the weight reads "72.5 kg"
    And the Me header shows the data source "intervals.icu" as "Not connected"
    When I press "Discard"
    And I press Back
    Then Data & connections offers a "Reconnect intervals.icu" button
    And the secret store holds no intervals.icu token
    And the latest athlete handed to the next ride is from "intervals.icu" with an FTP of 250 W and a weight of 72 kg

  Scenario: Connecting again allows the change, and the draft is still there
    Given intervals.icu rejects writes with 403
    When I press "Profile"
    Then the FTP reads "250 W"
    When I press "Edit profile"
    And I press "Raise Weight"
    And I press "Save"
    And intervals.icu accepts writes
    And I press "Data & connections"
    And I press "Reconnect intervals.icu" in the settings
    And the athlete approves the sign-in
    Then Data & connections shows "Connected as Alex Rider"
    When I press Back
    And I press "Profile"
    Then the weight reads "72.5 kg"
    And the button "Save" is enabled
    When I press "Save"
    Then the weight reads "72.5 kg"
    And the button "Save" is disabled

  Scenario: When intervals.icu cannot be reached the save is refused and the draft stays
    Given intervals.icu cannot be reached for writes
    When I press "Profile"
    Then the FTP reads "250 W"
    When I press "Edit profile"
    And I press "Raise Weight"
    And I press "Save"
    Then the page says "intervals.icu could not be reached: the value stays as it was."
    And the weight reads "72.5 kg"
    When intervals.icu can be reached for writes
    And I press "Save"
    Then the weight reads "72.5 kg"
    And the button "Save" is disabled

  Scenario: Offline, the save is refused as well
    And the local time is "2026-11-04 09:30"
    And the host is restarted while intervals.icu is unreachable
    And I reload the UI
    When I press "Profile"
    Then the FTP reads "250 W"
    When I press "Edit profile"
    And I press "Raise Weight"
    And I press "Save"
    Then the page says "intervals.icu could not be reached: the value stays as it was."
    And the weight reads "72.5 kg"
