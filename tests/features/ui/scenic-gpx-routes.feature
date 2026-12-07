@ui
Feature: GPX routes of ridrs Scenic on the ride page
  ridrs Scenic's routes ridden by their GPX (ADR 0153) are cards in its section Scenic, before its
  videos. A card names what it is, a GPX route, and how much of it has video. Its GPX can be
  downloaded already; riding it comes with its world (phase 2), so its details offer no Go and it
  is neither offered in the briefing nor in the ride menu.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-landscape-demo, ui-area-ride, ui-route-profile, video-source-scenic, download-ride-package, download-route-gpx, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: A GPX route is a card in the section Scenic
    When I press "Ride"
    Then the section "Scenic" lists "Testpass"
    And the route "Testpass" reads "GPX route"
    And the route "Testpass" reads "1 video · 50 % with video"

  Scenario: A GPX route can be downloaded, not ridden yet
    When I press "Ride"
    And I press "Testpass"
    Then the route details read "Riding this route comes soon"
    When I press "Download"
    Then the route details offer a "Remove from this device" button
    And the route details offer no "Go" button
