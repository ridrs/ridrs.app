@ui
Feature: Search GPX routes with partial video coverage
  Scenario: A global search distinguishes video coverage from local availability
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-area-ride, ui-search, video-source-scenic, download-ride-package, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And ridrs Scenic publishes "vg-col-de-pennes" only for routes
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Search"
    And I press "Routes"
    And I type "Testpass" into "Search"
    Then the search result "Testpass" reads "50 % video"
    And the search result "Testpass" reads "Not available offline"
    When I open the search result "Testpass"
    And I press "Download"
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is on the device
    When I press Back
    And I press "Search"
    And I press "Offline only"
    Then the search finds "Testpass"
    And the search result "Testpass" reads "50 % video"
    And the search result "Testpass" reads "Available offline"
