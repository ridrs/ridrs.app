@ui
Feature: The Me area shows and changes the chosen source's athlete profile
  FTP, weight, LTHR and maximum heart rate in the Me area are the chosen data source's (ADR 0075), not a preview of the
  area: they are read from the profile of the source and changed in the performance editor through
  "athlete.profile.update", which the host routes to the provider. A change is kept once it is
  saved (ADR 0142), handed to the next ride and still there when ridrs restarts. Values the Me area kept in its own preview document before the
  athlete profile existed are handed to the profile on this device once.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, profile-local" together with a test device plugin "test-device"
    And the test data source plugin is installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: Without values Me shows none, asks for them, and the first step starts from the usual ones
    When I press "Profile"
    Then the FTP reads "–"
    And the weight reads "–"
    And the LTHR reads "–"
    And the page says "Enter your FTP to see and set the power zones in watts."
    And the page says "Enter your lactate threshold heart rate (LTHR)"
    When I press "Enter LTHR"
    And I step the FTP up
    And I step the weight up
    Then the FTP reads "205 W"
    And the weight reads "75.5 kg"

  Scenario: A saved change is kept in the profile on this device and handed to the next ride
    When I press "Profile"
    And I press "Edit profile"
    And I step the FTP up
    And I step the weight up
    And I step the weight up
    And I press "Save changes"
    Then the latest athlete handed to the next ride is from "ridrs" with an FTP of 205 W and a weight of 76 kg
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the FTP reads "205 W"
    And the weight reads "76.0 kg"
    And the user settings hold the file "config/user/profile-local/athlete.json"

  Scenario: The maximum heart rate is changed in steps of 1 bpm and kept
    When I press "Profile"
    Then the maximum heart rate reads "–"
    When I press "Edit profile"
    And I step the maximum heart rate up
    Then the maximum heart rate reads "186 bpm"
    When I step the maximum heart rate down
    And I step the maximum heart rate down
    Then the maximum heart rate reads "184 bpm"
    And the page says "The maximum heart rate changes no zones."
    When I press "Save changes"
    Then the athlete profile on this device keeps a maximum heart rate of 184 bpm
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the maximum heart rate reads "184 bpm"

  Scenario: Me's old FTP and weight are handed to the profile once
    Given the Me area kept an FTP of 230 W and a weight of 80.5 kg before the athlete profile existed
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the FTP reads "230 W"
    And the weight reads "80.5 kg"
    And the latest athlete handed to the next ride is from "ridrs" with an FTP of 230 W and a weight of 80.5 kg
    And the Me area keeps no FTP and no weight of its own any more
    When I press "Edit profile"
    And I step the FTP up
    And I press "Save changes"
    And ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the FTP reads "235 W"
    And the weight reads "80.5 kg"

  # The preview kept 200 W and 72 kg as soon as anything in Me changed: not the rider's values.
  Scenario Outline: Me's old placeholder values are not handed to the profile
    Given the Me area kept an FTP of <ftp> W and a weight of <weight> kg before the athlete profile existed
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the Me area keeps no FTP and no weight of its own any more
    And the athlete profile on this device keeps the FTP "<kept ftp>" and the weight "<kept weight>"
    And the FTP reads "<shown ftp>"
    And the weight reads "<shown weight>"

    Examples:
      | ftp | weight | kept ftp | kept weight | shown ftp | shown weight |
      | 200 | 72.0   | none     | none        | –         | –            |
      | 200 | 80.5   | none     | 80.5        | –         | 80.5 kg      |
      | 230 | 72.0   | 230      | none        | 230 W     | –            |

  Scenario: Me's old values never replace a profile that already has values
    Given the athlete profile on this device holds an FTP of 250 W and a weight of 78.0 kg
    And the Me area kept an FTP of 230 W and a weight of 80.5 kg before the athlete profile existed
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the Me area keeps no FTP and no weight of its own any more
    And the athlete profile on this device keeps the FTP "250" and the weight "78"
    And the FTP reads "250 W"
    And the weight reads "78.0 kg"

  Scenario: The chosen source's values are shown and cannot be changed here when it is read only
    When I press "Settings"
    And I choose "Fixture cloud" in the row "Athlete profile"
    And I press "Close"
    And I press "Profile"
    Then the FTP reads "250 W"
    And the weight reads "90.0 kg"
    And the page says "Fixture cloud cannot be changed here."
    When I press "Edit profile"
    Then the FTP field is disabled
    And the weight field is disabled
    And the maximum heart rate field is disabled
    And the LTHR field is disabled
    And the page says "Fixture cloud cannot be changed here."

  Scenario: A source that cannot be read shows no values
    Given the test data source is unavailable
    And ridrs restarted
    And I reload the UI
    When I press "Settings"
    And I choose "Fixture cloud" in the row "Athlete profile"
    And I press "Close"
    And I press "Profile"
    Then the FTP reads "–"
    When I press "Edit profile"
    Then the FTP field is disabled

  Scenario: A remote source that only writes weight enables only the weight stepper and saves a draft
    Given the test data source writes only the weight
    And ridrs restarted
    And I reload the UI
    When I press "Settings"
    And I choose "Fixture cloud" in the row "Athlete profile"
    And I press "Close"
    And I press "Profile"
    Then the FTP reads "250 W"
    And the weight reads "90.0 kg"
    And the page says "Only weight can be changed on Fixture cloud."
    When I press "Edit profile"
    Then the FTP field is disabled
    And the maximum heart rate field is disabled
    And the weight field is enabled
    And the weight field is enabled
    And the page says "Only weight can be changed on Fixture cloud."
    When I step the weight up
    And I press "Save changes"
    Then the "me" screen is shown
    And the weight reads "90.5 kg"
    And the latest athlete handed to the next ride is from "fixture-cloud" with an FTP of 250 W and a weight of 90.5 kg
    When I press Back
    And I press "Settings"
    And I press "Deutsch"
    And I press Back
    And I press "Profil"
    Then the page says "Auf Fixture cloud kann nur das Gewicht geändert werden."
