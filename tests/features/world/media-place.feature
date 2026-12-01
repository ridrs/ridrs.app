Feature: The rider chooses where downloaded media lies
  Downloaded videos and music lie on this device, or in a folder the rider chose, such as one on an
  external drive (ADR 0131). Choosing a place moves all the media there at once, as a background
  job (ADR 0114). A move that was not finished goes on at the next start, unless the rider
  cancelled it. It waits while a ride runs. A test place stands in for the native app's storage,
  which the Rust tests of `ridrs-media` cover.

  Background:
    Given the ridrs plugins "activity-session, media-place" together with a test device plugin "test-device"
    And a test media place whose folder dialog answers "/Volumes/SSD/ridrs-media"

  Scenario: Choosing a folder moves the media there as a job
    Given the test move of media stops halfway
    And the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    Then the media place is '{"path":"/Volumes/SSD/ridrs-media","external":true,"connected":true,"moving":true}'
    And the job "media-place:move" is '{"kind":"move-media","name":"/Volumes/SSD/ridrs-media","status":"running","progress":0.5,"cancellable":true}'
    When the test move of media goes on
    Then the job "media-place:move" is '{"status":"done","progress":1,"cancellable":false}'
    And the media place is '{"moving":false}'

  Scenario: Closing the dialog changes nothing
    Given the folder dialog of the test media place is cancelled
    And the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    Then the media place is '{"path":"/device/media","external":false,"moving":false}'
    And there is no job "media-place:move"

  Scenario: Back to this device
    Given the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    And the job "media-place:move" is '{"status":"done"}'
    And the UI bridge calls "storage.set-media-place" with '{"action":"device"}'
    Then the job "media-place:move" is '{"name":"/device/media","status":"done"}'
    And the media place is '{"path":"/device/media","external":false}'

  Scenario: A cancelled move can go on later
    Given the test move of media stops halfway
    And the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    And the job "media-place:move" is '{"status":"running"}'
    And the UI bridge calls "job.cancel" with '{"key":"media-place:move"}'
    Then the job "media-place:move" is '{"status":"cancelled","cancellable":false}'
    And the media place is '{"moving":false,"rest":"stopped"}'
    When the test move of media goes on
    And the UI bridge calls "storage.set-media-place" with '{"action":"move-on"}'
    Then the job "media-place:move" is '{"status":"done"}'
    And the media place has nothing left to move

  Scenario: A failed move says why
    Given the test move of media fails with "No space left on device"
    And the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    Then the job "media-place:move" is '{"status":"failed","reason":"No space left on device"}'
    And the media place is '{"moving":false,"rest":"waiting"}'

  Scenario: An unfinished move goes on at the start
    Given the test media place has media left to move
    And the host has started
    Then the job "media-place:move" is '{"status":"done"}'

  Scenario: A move the rider cancelled does not go on by itself
    Given the test media place has media left to move after the rider cancelled
    And the host has started
    Then the media place is '{"moving":false,"rest":"stopped"}'
    And there is no job "media-place:move"

  Scenario: The move waits while a ride runs
    Given the test move of media stops halfway
    And the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    And the job "media-place:move" is '{"status":"running"}'
    And a ride starts
    Then the job "media-place:move" is '{"status":"paused","cancellable":true}'
    And the test move of media is paused

  Scenario: The rider pauses the move, which a ride does not let go on
    Given the test move of media stops halfway
    And the host has started
    When the UI bridge calls "storage.set-media-place" with '{"action":"choose"}'
    And the job "media-place:move" is '{"status":"running","pause":"pausable"}'
    And the UI bridge calls "job.pause" with '{"key":"media-place:move"}'
    Then the job "media-place:move" is '{"status":"paused","pause":"paused","cancellable":true}'
    And the test move of media is paused
    When a ride starts
    And the ride ends
    Then the job "media-place:move" is '{"status":"paused","pause":"paused"}'
    And the test move of media is paused
    When the UI bridge calls "job.resume" with '{"key":"media-place:move"}'
    Then the job "media-place:move" is '{"status":"running","pause":"pausable"}'
    And the test move of media is not paused
