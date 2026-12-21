@ui
Feature: The zones in the editor of Me
  Power zones and heart rate zones are edited on the one editor of Me (ADR 0142), beside each other
  below the performance values, opened with the one Edit in the header of the read-only Me page.
  The editor is plain: no scale with handles and no dial, only lists, text fields and buttons. Each
  kind shows its zone model as a list: the published model the zones are recognized as by their
  number and names (Coggan / Allen or Joe Friel for power, Coggan or Joe Friel Classic for heart
  rate), whether they are the model's own bounds ("Original"), changed ("Customized") or no model's
  ("Custom"), and the number of zones as a field. The zones are a table: each
  row has the zone's name, its range with the field of where it ends in watts or bpm, and that end's
  share of the FTP or LTHR; typing either moves it, and the arrow keys step the end. An end stays
  between its neighbours. Power zones are kept in % FTP, heart rate zones in bpm (ADR 0082). More
  zones are added above the highest, 10 % FTP or 5 bpm apart; fewer drop the highest. A heart rate
  zone of a model starts at its share of the LTHR rounded up, and the zone below ends one bpm under
  it.

  A model is chosen from a list and changes the zones in the editor at once; Nothing is kept before
  Save changes, and Cancel throws the draft away. Reset to default, one for each kind, puts the
  recognized model's own bounds back, never another model's.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-me, ui-hud-gauges, profile-local" together with a test device plugin "test-device"
    And the test data source plugin is installed
    And the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I press "Profile"

  Scenario: The default zones are Joe Friel's, in watts of the FTP and in bpm of the LTHR
    Then the power zones end at "137, 187, 225, 262, 300, 375"
    And the heart rate zones end at "137, 152, 159, 169, 175, 180"
    When I press "Edit profile"
    Then the power zone model is "Joe Friel – Cycling Power", "Original"
    And the FTP reads "250 W"
    And power zone 1 reads "Active Recovery" and "up to 137 W"
    And power zone 2 reads "Endurance" and "138–187 W"
    And the last power zone reads "Neuromuscular" and "from 376 W"
    And the share of power zone 1 reads "55"
    When I press "Cancel"
    And I press "Edit profile"
    Then the heart rate zone model is "Joe Friel Classic – Cycling HR", "Original"

  Scenario: The overview shows the zones as a table, read only
    Then the performance values come first, without a heading, in the order "FTP, W/kg, Weight, LTHR, Max HR"
    And the performance picture lies behind the title and the performance values, not behind the zones
    And Me offers one Edit, "Edit profile", in its header, with a pencil
    And the sections of Me are "Power zones, Heart rate zones", one below the other
    And power zone 2 on Me reads "Endurance" and "138–187 W"
    And the last power zone on Me reads "Neuromuscular" and "from 376 W"
    And heart rate zone 1 on Me reads "Active Recovery" and "up to 137 bpm"
    And the power zones on Me have the column headings "Zone, Name, Range (W)"
    And the heart rate zones on Me have the column headings "Zone, Name, Range (bpm)"
    And the zones on Me show no zone model line
    And the zones on Me offer no field

  Scenario: Me shows the ride's power and heart rate dials, lit as in the ride to the end of the zone pointed at
    Then the ride's power dial on Me shows 250
    And the ride's power dial on Me draws every zone in full
    And the ride's heart rate dial on Me shows 170
    When I point at power zone 1 on Me
    Then the ride's power dial on Me shows 137
    When I point at power zone 3 on Me
    Then the ride's power dial on Me shows 225
    And the ride's power dial on Me is lit as in the ride up to zone 3
    And the ride's power dial on Me is not lit to the end of its scale
    When I point at power zone 7 on Me
    Then the ride's power dial on Me shows 376
    And the ride's power dial on Me is lit to the end of its scale
    And the ride's power dial on Me is lit as in the ride up to zone 7
    When I point at power zone 6 on Me
    Then the ride's power dial on Me shows 375
    And the ride's power dial on Me is lit as in the ride up to zone 6

  Scenario: More zones are added above the highest, and a new one is named
    When I press "Edit profile"
    And I set the number of power zones to 8
    Then the power zones number 8
    And power zone 6 reads "Anaerobic Capacity" and "301–375 W"
    And power zone 7 reads "Neuromuscular" and "376–400 W"
    And the last power zone reads "" and "from 401 W"
    And the power zone model is "Custom zones", "Custom"
    When I name power zone 8 "Sprint"
    And I press "Save changes"
    Then the local athlete profile has 8 power zones with the upper bounds "55, 75, 90, 105, 120, 150, 160, open"
    And the last power zone on Me reads "Sprint" and "from 401 W"

  Scenario: Fewer zones drop the highest, and heart rate zones are added in whole bpm
    When I press "Edit profile"
    And I set the number of power zones to 5
    Then the power zones number 5
    And the last power zone reads "VO2 Max" and "from 263 W"
    When I set the number of heart rate zones to 8
    Then heart rate zone 7 reads "Anaerobic Capacity" and "181–185 bpm"
    And the last heart rate zone reads "" and "from 186 bpm"

  Scenario: A typed bound is saved
    When I press "Edit profile"
    And I set the bound of power zone 3 to "230"
    Then the bound of power zone 3 is at 230
    And power zone 3 reads "Tempo" and "188–230 W"
    And power zone 4 reads "Threshold" and "231–262 W"
    And the power zone model is "Joe Friel – Cycling Power", "Customized"
    And the page says "Not saved yet."
    When I press "Save changes"
    Then the "me" screen is shown
    And the power zones end at "137, 187, 230, 262, 300, 375"
    And the local athlete profile has 7 power zones with the upper bounds "55, 75, 92, 105, 120, 150, open"
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the power zones end at "137, 187, 230, 262, 300, 375"
    When I press "Edit profile"
    Then the power zone model is "Joe Friel – Cycling Power", "Customized"

  Scenario: A share of the FTP or the LTHR is typed in %
    When I press "Edit profile"
    And I set the share of power zone 3 to "92"
    Then the bound of power zone 3 is at 230
    And power zone 3 reads "Tempo" and "188–230 W"
    When I press "Save changes"
    Then the local athlete profile has 7 power zones with the upper bounds "55, 75, 92, 105, 120, 150, open"
    When I press "Edit profile"
    Then the share of heart rate zone 1 reads "80.6"
    When I set the share of heart rate zone 1 to "82"
    Then the bound of heart rate zone 1 is at 139
    And heart rate zone 2 reads "Endurance" and "140–152 bpm"

  Scenario: The arrow keys step a bound, and it stays between its neighbours
    When I press "Edit profile"
    And I press "ArrowUp" on the bound of power zone 2
    Then the bound of power zone 2 is at 188
    And power zone 3 reads "Tempo" and "189–225 W"
    When I press "PageUp" on the bound of power zone 2
    And I press "PageUp" on the bound of power zone 2
    And I press "PageUp" on the bound of power zone 2
    And I press "PageUp" on the bound of power zone 2
    Then the bound of power zone 2 is at 224
    And the bound of power zone 3 is at 225

  Scenario: A bound that would pass its neighbour is held next to it
    When I press "Edit profile"
    And I set the bound of power zone 3 to "120"
    Then the bound of power zone 3 is at 188
    And power zone 2 reads "Endurance" and "138–187 W"
    And power zone 3 reads "Tempo" and "188–188 W"

  Scenario: Cancel throws the changes away
    When I press "Edit profile"
    And I set the bound of heart rate zone 1 to "140"
    And I press "Cancel"
    Then the "me" screen is shown
    And the heart rate zones end at "137, 152, 159, 169, 175, 180"
    And the local athlete profile has 7 heart rate zones with the upper bounds "137, 152, 159, 169, 175, 180, open"

  Scenario: A zone model chosen from the list changes the editor at once
    When I press "Edit profile"
    And I choose the zone model "Coggan / Allen"
    Then the power zone model is "Coggan / Allen", "Original"
    And the power zones end at "137, 187, 225, 262, 300"
    And power zone 6 reads "Anaerobic Capacity" and "from 301 W"
    And the page says "Z7 Neuromuscular Power: not configured."
    When I press "Save changes"
    Then the "me" screen is shown
    And the local athlete profile has 6 power zones with the upper bounds "55, 75, 90, 105, 120, open"
    When I press "Edit profile"
    Then the power zone model is "Coggan / Allen", "Original"
    And the zone models in the editor name no FTP or LTHR

  Scenario: A model chosen over adjusted bounds replaces them, and Cancel brings them back
    When I press "Edit profile"
    And I set the bound of power zone 3 to "230"
    Then the page says "Choosing a zone model replaces your adjusted bounds."
    When I choose the zone model "Coggan / Allen"
    Then the power zone model is "Coggan / Allen", "Original"
    And the power zones end at "137, 187, 225, 262, 300"
    When I press "Cancel"
    Then the "me" screen is shown
    And the power zones end at "137, 187, 225, 262, 300, 375"
    When I press "Edit profile"
    Then the power zone model is "Joe Friel – Cycling Power", "Original"

  Scenario: The Coggan heart rate model has five zones of the LTHR
    When I press "Edit profile"
    And I choose the zone model "Coggan – Heart Rate"
    Then the heart rate zone model is "Coggan – Heart Rate", "Original"
    And the heart rate zones end at "117, 142, 161, 178"
    And heart rate zone 5 reads "VO2 Max" and "from 179 bpm"

  Scenario: Reset to default puts the recognized model's bounds back, not another model's
    When I press "Edit profile"
    And I choose the zone model "Coggan / Allen"
    And I press "Save changes"
    And I press "Edit profile"
    And I set the bound of power zone 1 to "150"
    Then the power zone model is "Coggan / Allen", "Customized"
    When I press "Reset power zones to default"
    Then the power zone model is "Coggan / Allen", "Original"
    And the power zones end at "137, 187, 225, 262, 300"
    And the button "Reset power zones to default" is disabled

  Scenario: Renamed zones are no model's
    When I press "Edit profile"
    And I name power zone 2 "Base"
    Then the power zone model is "Custom zones", "Custom"
    And the button "Reset power zones to default" is disabled
    When I press "Save changes"
    And I press "Edit profile"
    Then the power zone model is "Custom zones", "Custom"

  Scenario: The number of zones is held between two and ten, and kept
    When I press "Edit profile"
    And I set the number of power zones to 12
    Then the power zones number 10
    When I set the number of power zones to 9
    Then the power zones number 9
    When I press "Save changes"
    And ridrs restarted
    And I reload the UI
    And I press "Profile"
    And I press "Edit profile"
    Then the power zones number 9

  Scenario: Back with changes moves the focus to Save changes, and without them returns to Me
    When I press "Edit profile"
    And I set the bound of power zone 3 to "230"
    And I press Back
    Then the focus is on "Save changes"
    When I press "Cancel"
    And I press "Edit profile"
    And I press Back
    Then the "me" screen is shown
    When I press "Edit profile"
    Then the power zone model is "Joe Friel – Cycling Power", "Original"

  Scenario: The list offers the zone models of its kind and names custom zones
    When I press "Edit profile"
    Then the power zone model list offers "Coggan / Allen, Joe Friel – Cycling Power"
    And the power zone model list shows "Joe Friel – Cycling Power"
    When I name power zone 2 "Base"
    Then the power zone model list shows "Custom zones"
    And the heart rate zone model list offers "Coggan – Heart Rate, Joe Friel Classic – Cycling HR"

  Scenario: A source that cannot be changed offers no change
    When I press "Settings"
    And I choose "Fixture cloud" in the row "Athlete profile"
    And I press "Close"
    And I press "Profile"
    And I press "Edit profile"
    Then the FTP field is disabled
    And the button "Save changes" is disabled

  Scenario: The zone editors are in German
    When I press "Settings"
    And I press "Deutsch"
    And I press "Schließen"
    And I press "Profil"
    Then the page says "Leistungszonen"
    And the page says "Herzfrequenzzonen"
    When I press "Profil bearbeiten"
    Then the page offers a "Leistungszonen: Zonenmodell" list
    And the page offers a "Herzfrequenzzonen: Zonenmodell" list
    And the page offers the field "Anzahl Leistungszonen"
    And the page offers a "Änderungen speichern" button
    And the page offers a "Leistungszonen auf Standard zurücksetzen" button
