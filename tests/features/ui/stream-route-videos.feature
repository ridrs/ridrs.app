@ui
Feature: A route whose videos can be streamed is ridden without a download
  A video whose downloader can stream it (ADR 0178) need not be downloaded before the ride: its
  bytes come from the internet into a cache on the device, minutes ahead of the rider. Streaming
  is the normal way to ride such a route. Go opens the briefing while the videos connect.
  Start Ride waits for the route itself (ADR 0201). Download stays beside Go, to
  ride offline. The route's own files are downloaded; its videos are streamed, count as loaded,
  and the route says that they need the internet while riding.

  The route is the invented Testpass of tests/fixtures/scenic with its one video
  "vg-col-de-pennes", whose downloader here streams it but cannot download it.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-briefing, ui-workout-chart, ui-garage, ui-devices, library-ridrs, profile-local, ui-area-ride, ui-route-profile, ui-world-route, video-source-scenic, download-route-gpx, route-download-jobs, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"
    And a test downloader streams ride packages but cannot download them
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I press "Ride"
    And I press "Testpass"
    Then the focus is on "Go"

  Scenario: Go streams the route's videos and goes on to the briefing
    Then the route offer "video-source-scenic/track-1" can be streamed
    And the route details offer a "Go" button
    And the route details offer a "Download" button
    And the page offers no "Stream" button
    And the focus is on "Go"
    When I press Enter
    Then the test downloader was asked to stream the route "video-source-scenic/vg-col-de-pennes"
    And eventually the route offer "video-source-scenic/track-1" is on the device
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "1 of 1 videos loaded"
    And the briefing's route reads "Needs the internet"

  Scenario: Go streams the videos a download left missing
    When I press "Download"
    Then the route offer "video-source-scenic/vg-col-de-pennes" is "failed"
    And the page offers no "Stream videos" button
    When I press "Go"
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And the "briefing" screen is shown

  Scenario: Start in the briefing streams a route not on the device and starts the ride
    When I press "Go"
    And eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    And I press "Change route"
    And I press "All"
    And I press "Grimone - 1 - Gorges des Gâts"
    And I press "Confirm"
    Then the page offers no "Stream route" button
    And the page offers a "Download route" button
    When I move the focus to "Start Ride"
    And I press Enter
    Then the test downloader was asked to stream the route "video-source-scenic/vg-col-de-grimone-1"
    And eventually the route offer "video-source-scenic/vg-col-de-grimone-1" is streamed
    And eventually the ride was requested in the world "ui-world-video/landscape" on the route "video-source-scenic/vg-col-de-grimone-1"

  Scenario: Save a streamed route with one action and show the quality and a slow connection
    When I press "Go"
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "720p"
    And the briefing's route reads "Slow connection"
    When the test downloader can keep its stream offline
    And I move the focus to "Make available offline"
    And I press Enter
    Then the test downloader was asked to save "video-source-scenic/vg-col-de-pennes" offline
    And there is a finished download job "Col de Pennes - Climb it twice!"
    And the briefing's route reads "Available offline"
    And the page offers no "Make available offline" button
    And the focus is on "Change route"

  Scenario: A stream that could not reopen is not a failed download
    When a saved stream of "video-source-scenic/vg-col-de-pennes" cannot reconnect
    And I press Back
    Then the route "Col de Pennes - Climb it twice!" reads "Stream unavailable"
    And the route "Col de Pennes - Climb it twice!" does not read "Download failed"
    And there is no download job for the stream "video-source-scenic/vg-col-de-pennes"

  Scenario: A real download failure remains distinct from an earlier stream problem
    When a saved stream of "video-source-scenic/vg-col-de-pennes" cannot reconnect
    And I press Back
    And I press "Col de Pennes - Climb it twice!"
    Then the route details read "Stream unavailable"
    When I press "Make available offline"
    Then the route details read "Download failed: The server is busy"
    And the route details do not read "Stream unavailable"

  Scenario: Go opens the briefing while a standalone stream is still looking up its quality
    When I press Back
    And I press "Col de Pennes - Climb it twice!"
    And the test downloader takes its time to read the qualities
    And I press "Go"
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then the briefing's route reads "Connecting"
    And there is no download job for the stream "video-source-scenic/vg-col-de-pennes"
    When I press "Start Ride"
    And I press "Start Ride"
    Then 0 rides were requested
    When the test downloader has read the qualities
    Then eventually the ride was requested in the world "ui-world-video/landscape" on the route "video-source-scenic/vg-col-de-pennes"
    And 1 ride was requested
    And the test downloader received only one stream request

  Scenario: Go lets the rider choose a workout and ride the GPX while the video is pending
    Given the test downloader takes its time to read the qualities
    When I press Enter
    Then the "briefing" screen is shown
    When I press "No workout"
    And I press "Confirm"
    Then eventually the route offer "video-source-scenic/track-1" is on the device
    And the briefing's route reads "Connecting"
    And the briefing's route reads "0 of 1 videos loaded"
    When I press "Start Ride"
    Then 1 ride was requested
    When the test downloader has read the qualities
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And 1 ride was requested

  Scenario: Leaving the briefing while a stream is opening cancels a pending start
    When I press Back
    And I press "Col de Pennes - Climb it twice!"
    And the test downloader takes its time to read the qualities
    And I press "Go"
    And I press "No workout"
    And I press "Confirm"
    And I press "Start Ride"
    And I press Back
    And the test downloader has read the qualities
    Then eventually the route offer "video-source-scenic/vg-col-de-pennes" is streamed
    And 0 rides were requested

  @briefing-handoff
  Scenario: A refused briefing leaves the video idle until Go succeeds
    When I press Back
    And I press "Col de Pennes - Climb it twice!"
    Given the next briefing handoff fails
    When I press "Go"
    Then the test downloader received no stream request
    And the briefing handoff error is announced
    And the focus is on "Go"
    When I press Enter
    Then the "briefing" screen is shown
    And the test downloader was asked to stream the route "video-source-scenic/vg-col-de-pennes"
    And the test downloader received only one stream request
