@ui
Feature: Late replies to a cancelled download quality lookup
  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-landscape-demo, ui-area-ride, ui-route-profile, video-source-scenic, data-archive-node, storage-media-node, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local" together with the simulated downloads
    And a test downloader offers the qualities "720p" for ride packages
    And the briefing fixture routes are installed
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And the test downloader takes its time to read the qualities
    When I press "Ride"

  Scenario: Cancel from route card
    When I press "Download Col de Pennes - Climb it twice!"
    Then the quality dialog reads "Reading the qualities…"
    When I press Back
    Then the route details offer a "Download" button
    When the test downloader has read the qualities
    Then the test downloader was asked for no route

  Scenario: Cancel from details
    When I press "Col de Pennes - Climb it twice!"
    And I press "Download"
    Then the quality dialog reads "Reading the qualities…"
    When I press Back
    Then the route details offer a "Download" button
    When the test downloader has read the qualities
    Then the test downloader was asked for no route

  Scenario: Cancel from briefing
    When I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I press "All"
    And I press "Col de Pennes - Climb it twice!"
    And I press "Confirm"
    And I press "Download route"
    When I press Back
    Then the page offers a "Download route" button
    When the test downloader has read the qualities
    Then the test downloader was asked for no route

  Scenario: A single late quality starts exactly once from route card
    When I press "Download Col de Pennes - Climb it twice!"
    Then the quality dialog reads "Reading the qualities…"
    When the test downloader has read the qualities
    Then the test downloader was asked for the route "video-source-scenic/vg-col-de-pennes" in "720p"

  Scenario: A single late quality starts exactly once from details
    When I press "Col de Pennes - Climb it twice!"
    And I press "Download"
    Then the quality dialog reads "Reading the qualities…"
    When the test downloader has read the qualities
    Then the test downloader was asked for the route "video-source-scenic/vg-col-de-pennes" in "720p"

  Scenario: A single late quality starts exactly once from briefing
    When I press "Short loop"
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I press "All"
    And I press "Col de Pennes - Climb it twice!"
    And I press "Confirm"
    And I press "Download route"
    When the test downloader has read the qualities
    Then the test downloader was asked for the route "video-source-scenic/vg-col-de-pennes" in "720p"

  Scenario: Cancel from the card before the delayed dialog opens
    When I press "Download Col de Pennes - Climb it twice!"
    And I press Back
    When the test downloader has read the qualities
    Then the test downloader was asked for no route
