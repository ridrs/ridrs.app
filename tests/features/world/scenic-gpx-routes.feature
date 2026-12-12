Feature: Routes of ridrs Scenic ridden by their GPX
  Besides its videos, ridrs Scenic lists routes its editors uploaded as GPX, with videos assigned
  to stretches of them (the catalog's `tracks`, docs/formats/scenic-ride-catalog-v1.md, ADR 0153).
  `video-source-scenic` offers each as a route of the kind `route`: the GPX decides the ride, the
  videos are pictures along it. Its download is its GPX (`ridrs-route`), which the downloader
  `download-route-gpx` keeps in the route's folder with the catalog's stretches beside it. Its
  videos are downloaded with it, each as a video route of its own that other routes share (ADR
  0155). Such a route is ridden in the route world (ADR 0154).

  No scenario reaches the real ridrs Scenic: it is simulated, and lists the invented route of
  tests/fixtures/scenic where a scenario asks for it.

  Background:
    Given the ridrs plugins "video-source-scenic, download-ride-package, download-route-gpx, data-archive-node, storage-media-node" together with the simulated downloads
    And ridrs Scenic also lists the GPX route "track-1"

  Scenario: A GPX route of ridrs Scenic is offered beside its videos
    When the host has started
    Then the video source "video-source-scenic" offers 24 routes
    And the route offer "video-source-scenic/track-1" is titled "Testpass"
    And the route offer "video-source-scenic/track-1" is ridden by its GPX
    And the route offer "video-source-scenic/track-1" is "fetchable"
    And the route offer "video-source-scenic/track-1" has 1 video along 50 % of it

  Scenario: Downloading a GPX route keeps its GPX and its stretches, and downloads its videos
    Given the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    Then the route offer "video-source-scenic/track-1" is "ready"
    And the route offer "video-source-scenic/track-1" names the files "route.gpx, segments.json"
    And the route folder "video-source-scenic/track-1" holds the GPX ridrs Scenic serves
    And the stretches of the route folder "video-source-scenic/track-1" are "0-1000 none, 1000-2500 vg-col-de-pennes 30-330 s, 2500-3000 none"
    And the route offer "video-source-scenic/vg-col-de-pennes" is "ready"
    And the media storage holds the route "video-source-scenic/vg-col-de-pennes" titled "Test route"

  Scenario: A downloaded GPX route is there after a restart, also without a network
    Given the host has started
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    And the route offer "video-source-scenic/track-1" is "ready"
    And ridrs Scenic cannot be reached
    When ridrs restarted
    Then the route offer "video-source-scenic/track-1" is "ready"

  Scenario: A GPX that is not the one of the catalog is not kept
    Given ridrs Scenic serves the GPX of "track-1" damaged
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    Then the route offer "video-source-scenic/track-1" is "failed"
    And the route folder "video-source-scenic/track-1" holds no GPX

  Scenario: A downloaded GPX route can be removed
    Given the host has started
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    And the route offer "video-source-scenic/track-1" is "ready"
    When the UI bridge calls "route.remove" with '{"key":"video-source-scenic/track-1"}'
    Then the route offer "video-source-scenic/track-1" is "fetchable"
    And the route folder "video-source-scenic/track-1" holds no GPX

  # The terrain around a route (ADR 0163, docs/formats/ridrs-route-terrain-v1.md): Scenic lists it
  # with the route's GPX, and the route's download takes it along, beside the GPX.

  Scenario: A GPX route with terrain is offered with the size of both and credits the terrain's sources
    Given ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    When the host has started
    Then the route offer "video-source-scenic/track-1" is "fetchable" with the size of its GPX and its terrain
    And the route offer "video-source-scenic/track-1" credits "Copernicus test" and "DTM test, CC BY 4.0"

  Scenario: Downloading a GPX route with terrain keeps the terrain beside the GPX
    Given ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    Then the route offer "video-source-scenic/track-1" is "ready"
    And the route offer "video-source-scenic/track-1" names the files "route.gpx, segments.json, terrain.pmtiles"
    And the route folder "video-source-scenic/track-1" holds the GPX ridrs Scenic serves
    And the route folder "video-source-scenic/track-1" holds the terrain ridrs Scenic serves

  Scenario: A terrain that is not the one of the catalog is not kept, nor the GPX
    Given ridrs Scenic lists the terrain of tests/fixtures/terrain for "track-1"
    And ridrs Scenic serves the terrain of "track-1" damaged
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    Then the route offer "video-source-scenic/track-1" is "failed"
    And the route folder "video-source-scenic/track-1" holds no GPX
    And the route folder "video-source-scenic/track-1" holds no terrain

  # A video published only for routes (ADR 0176): ridrs Scenic lists it in the catalog's
  # `track_videos`, not in `routes`. It comes with its route like any video of a route, but it is
  # no route of its own: its offer says so, and the app lists it nowhere.
  Scenario: A video published only for routes is offered for its route, not as a route of its own
    Given ridrs Scenic publishes "vg-col-de-pennes" only for routes
    When the host has started
    Then the video source "video-source-scenic" offers 24 routes
    And the route offer "video-source-scenic/vg-col-de-pennes" is offered only for routes
    And the route offer "video-source-scenic/vg-cdp-aucelon-roanne" is offered as a route of its own

  Scenario: A video published only for routes comes with the download of its route
    Given ridrs Scenic publishes "vg-col-de-pennes" only for routes
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/track-1"}'
    Then the route offer "video-source-scenic/track-1" is "ready"
    And the route offer "video-source-scenic/vg-col-de-pennes" is "ready"
