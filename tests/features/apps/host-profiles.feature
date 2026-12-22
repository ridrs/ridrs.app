@e2e
Feature: Host profiles with optional providers
  A known optional contract can be used without its provider. The CLI has no native
  HTTP service. Only Bluetooth hardware is replaced for this start.

  Scenario: Headless starts its full profile without HTTP and reads the saved Scenic catalog
    Given the plugin directories "plugins, tests/fixtures/plugins/simulated-trainer, tests/fixtures/plugins/catalog-observer"
    And the plugin "transport-ble-noble" is disabled
    And the headless data directory has a saved Scenic catalog
    When I start the headless app with these options
    And the app has logged "host started"
    Then the CLI started exactly the expected headless plugins and the two fixtures
    And the app has logged "Cached Scenic route available without HTTP"
    When I send the app an interrupt signal
    Then the app exited with code 0

  Scenario: Tabata Songs can start without HTTP and leaves the song list empty
    Given the ridrs plugins "music-tabata-songs" running
    Then the plugin "music-tabata-songs" is in the state "started"
    And the Tabata song list is empty

  Scenario: Tabata Songs uses the optional HTTP provider when one is present
    Given Tabata Songs has an HTTP provider for a single song
    When the host has started
    Then the song "Run" appears in the Tabata song list
