@ui
Feature: Changes in the app's areas take effect at once and are kept
  Like in a phone app, there is no Save: every change in an area takes effect when it is made and
  is still there after ridrs restarts. Each area keeps its own changes as a user settings
  document of its plugin (ADR 0059).

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-landscape-demo, ui-devices, ui-area-ride, ui-route-profile, ui-area-training, library-ridrs, ui-area-me, ui-settings, profile-local, ui-recycle-bin" together with a test device plugin "test-device"
    And the local time is "2026-11-04 08:00"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: A favourite route is kept
    When I press "Ride"
    And I press "Favourite Demo course"
    Then the button "Favourite Demo course" is on
    When ridrs restarted
    And I reload the UI
    And I press "Ride"
    Then the button "Favourite Demo course" is on
    And the user settings hold the file "config/user/ui-area-ride/preview.json"

  Scenario: Two clicks from a route to the ride
    When I press "Ride"
    And I press "Demo course"
    And I press "Go"
    Then the "activity" screen is shown

  Scenario: A workout dragged onto a day is kept
    When I press "Training"
    And I drag the workout "Gentle Waves" onto "Friday"
    Then the calendar day "Friday" lists "Gentle Waves"
    When ridrs restarted
    And I reload the UI
    And I press "Training"
    Then the calendar day "Friday" lists "Gentle Waves"

  Scenario: A planned workout is moved to another day by dragging
    When I press "Training"
    And I drag the planned workout "VO2 Max 5×4" onto "Friday"
    Then the calendar day "Friday" lists "VO2 Max 5×4"
    And the calendar day "Thursday" lists no "VO2 Max 5×4"

  Scenario: A day that has passed takes no workout
    When I press "Training"
    And I drag the workout "Gentle Waves" onto "Monday"
    Then the calendar day "Monday" lists no "Gentle Waves"
    When I drag the planned workout "VO2 Max 5×4" onto "Monday"
    Then the calendar day "Thursday" lists "VO2 Max 5×4"

  Scenario: A skipped workout of a day that has passed is moved to a day ahead or removed
    When I press "Training"
    And I drag the planned workout "Sweet Spot 3×12" onto "Monday"
    Then the calendar day "Tuesday" lists "Sweet Spot 3×12"
    When I drag the planned workout "Sweet Spot 3×12" onto "Friday"
    Then the calendar day "Friday" lists "Sweet Spot 3×12"
    And the calendar day "Tuesday" lists no "Sweet Spot 3×12"
    When I drag the planned workout "Sweet Spot 3×12" into the bin
    Then the calendar day "Friday" lists no "Sweet Spot 3×12"

  Scenario: The calendar shows the days side by side with nothing to select
    When I press "Training"
    Then the calendar shows the week starting "2026-11-02"
    And the Training area has no button "Wednesday"
    And the Training area has no button "Later"
    And the Training area has no button "Undo"

  Scenario: The arrows page through the weeks
    When I press "Training"
    And I press "Next week"
    Then the calendar shows the week starting "2026-11-09"
    When I press "Previous week"
    And I press "Previous week"
    Then the calendar shows the week starting "2026-10-26"

  Scenario: "This week" leads back from another week, as the one way back
    When I press "Training"
    Then the Training area has no button "This week"
    When I press "Next week"
    And I press "Next week"
    Then the calendar's heading "Nov – " links "This week"
    When I press "This week"
    Then the calendar shows the week starting "2026-11-02"
    And the Training area has no button "This week"

  Scenario: The calendar of ridrs takes workouts in this week only
    When I press "Training"
    And I press "Next week"
    And I drag the workout "Gentle Waves" onto "Friday"
    Then the calendar day "Friday" lists no "Gentle Waves"

  Scenario: The large calendar is a page of its own
    When I press "Training"
    And I press "Open large calendar"
    Then the large calendar is shown
    And the large calendar shows the month "2026-11"
    And the calendar date "2026-11-05" lists "VO2 Max 5×4"
    And the Training area has no button "Open large calendar"
    When I press Back
    Then the Training area has the button "Open large calendar"

  Scenario: The large calendar pages through the months
    When I press "Training"
    And I press "Open large calendar"
    Then the large calendar shows the month "2026-11"
    And the Training area has no button "This month"
    When I press "Next month"
    Then the large calendar shows the month "2026-12"
    And the calendar's heading "December 2026" links "This month"
    And the calendar date "2026-12-31" is shown
    When I press "Previous month"
    And I press "Previous month"
    Then the large calendar shows the month "2026-10"
    When I press "This month"
    Then the large calendar shows the month "2026-11"
    And the Training area has no button "This month"

  Scenario: The FTP is changed in steps and kept
    When I press "Profile"
    And I press "Edit profile"
    And I step the FTP up
    And I step the FTP up
    Then the FTP reads "210 W"
    When I press "Save changes"
    Then the FTP reads "210 W"
    When ridrs restarted
    And I reload the UI
    And I press "Profile"
    Then the FTP reads "210 W"

  Scenario: A setting takes effect at once and is kept
    When I press "Settings"
    And I press "Imperial"
    Then the button "Imperial" is on
    And the button "Metric" is off
    When ridrs restarted
    And I reload the UI
    And I press "Settings"
    Then the button "Imperial" is on

  Scenario: Each page searches only its own catalogue
    When I type "sweet" into "Search"
    Then the search finds ""
    When I type "demo" into "Search"
    Then the search finds "Demo course"
    When I press "Training"
    Then the "training" screen is shown
    And no dialog is shown
    When I type "demo" into "Search"
    Then the search finds ""
    And I type "sweet" into "Search"
    Then the search finds "Sweet Spot 3×12"
    And the "training" screen is shown
    When I press "Ride"
    Then the "main" screen is shown
    And the search finds "Demo course"
    When I open the search result "Demo course"
    Then the "ride" screen is shown
