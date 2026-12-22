@ui @training @ride-save
Feature: A finished ride has an explicit local outcome
  Scenario: No recorder is installed
    Given the ridrs plugins "activity-session, ui-main-screen, ui-activity-screen, ui-debriefing" together with a test device plugin "test-device"
    And the host has started
    And the ridrs UI is shown
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    Then the debriefing shows "No recorder is available."
    When I press "Close"
    Then the "main" screen is shown

  Scenario: A failed seal after Save stays visible
    Given the ridrs plugins "activity-session, recording-session, export-fit, ui-main-screen, ui-activity-screen, ui-debriefing" together with the simulated intervals.icu
    And the host has started
    And the ridrs UI is shown
    And the first ride seal waits and fails
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Save"
    And the held ride seal fails
    Then the debriefing shows "The ride could not be recorded."
    And the focus is on "Close"
    When I press Enter
    Then the "main" screen is shown

  Scenario: A refused deletion leaves the ride available and can be confirmed again
    Given the ridrs plugins "activity-session, recording-session, export-fit, ui-main-screen, ui-activity-screen, ui-debriefing" together with the simulated intervals.icu
    And the host has started
    And the ridrs UI is shown
    And the disk refuses the next recording delete
    When I start a free ride
    And I press "Menu"
    And I press "Finish ride"
    And I press "Delete"
    And I press "Yes"
    Then the debriefing shows "The ride could not be deleted."
    And the memory storage keeps the ride's recording and FIT file
    When I press "Delete"
    And I press "Yes"
    Then the "main" screen is shown
    And the memory storage holds no recording and no FIT file
