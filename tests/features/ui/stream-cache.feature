@ui
Feature: The settings show the cache of streamed videos
  A streamed video (ADR 0178) leaves its bytes in a cache on the device, so that a second ride
  reads them again from there. Settings › General shows how much the cache holds and its limit,
  20 GB at first: over it, the videos read longest ago leave the cache, never one being streamed.
  The rider can change the limit and clear the cache. Without a cache, as in the headless app, the
  section is absent. The settings are off the ride path: a pointer may be needed.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, media-stream-cache" together with a test device plugin "test-device"

  Scenario: The settings show the cache and change its limit
    Given a test stream cache holding 3.2 GB of 20 GB
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the stream cache in the settings reads "3.2 GB of 20 GB"
    When I set the stream cache limit to 50 GB
    Then the test stream cache has a limit of 50 GB
    And the stream cache in the settings reads "3.2 GB of 50 GB"

  Scenario: Clearing the cache empties it
    Given a test stream cache holding 3.2 GB of 20 GB
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press "Clear cache"
    Then the stream cache in the settings reads "0 GB of 20 GB"

  Scenario: Without a cache of streamed videos the settings show none
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the settings show no stream cache
