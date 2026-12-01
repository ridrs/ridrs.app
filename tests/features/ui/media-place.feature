@ui
Feature: The settings say where downloaded media lies
  Settings › General has a section for the place of downloaded videos and music (ADR 0131): the
  folder, a button to choose another and, where it is not on this device, one to bring the media
  back. The move is a job on the jobs page. Without a storage that can move, as in the headless
  app, the section is absent. The settings are off the ride path: a pointer may be needed.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-jobs, media-place" together with a test device plugin "test-device"

  Scenario: Choosing a folder shows the move in the settings and as a job
    Given a test media place whose folder dialog answers "/Volumes/SSD/ridrs-media"
    And the test move of media stops halfway
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the media place in the settings reads "/device/media"
    When I press "Choose folder…"
    Then the media place in the settings reads "/Volumes/SSD/ridrs-media"
    And the media place in the settings says "Moving the media here. See Jobs for the progress."
    When I press Back
    And I press "Jobs"
    Then the jobs page lists "Move videos and music: /Volumes/SSD/ridrs-media" as "50 %"

  Scenario: A refused folder says why
    Given a test media place whose folder dialog answers "/Volumes/SSD/ridrs-media"
    And the test media place refuses the folder with "The folder cannot be written"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    And I press "Choose folder…"
    Then the media place in the settings says "The folder cannot be written"
    And the media place in the settings reads "/device/media"

  Scenario: A drive that is not connected
    Given a test media place whose folder dialog answers "/Volumes/SSD/ridrs-media"
    And the test media place lies on a drive that is not connected
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the media place in the settings says "Not connected. Connect the drive and restart ridrs."

  Scenario: No section without a storage that can move
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Settings"
    Then the settings show no media place
