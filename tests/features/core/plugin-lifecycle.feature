@phase-1
Feature: Plugin lifecycle
  Every plugin passes through initialize, start, stop and dispose.
  The host drives these hooks in dependency order and isolates failures.

  Background:
    Given the capability contracts:
      | capability | cardinality |
      | demo.clock | single      |

  Scenario: The host drives the complete lifecycle in dependency order
    Given the plugins:
      | id    | provides   | requires   |
      | clock | demo.clock |            |
      | watch |            | demo.clock |
    When the host starts
    And the host stops
    And the host is disposed
    Then the lifecycle hooks were called in this order:
      | plugin | hook       |
      | clock  | initialize |
      | watch  | initialize |
      | clock  | start      |
      | watch  | start      |
      | watch  | stop       |
      | clock  | stop       |
      | watch  | dispose    |
      | clock  | dispose    |
    And all plugins are in the state "disposed"

  Scenario: Asynchronous hooks are awaited before dependents continue
    Given the plugins:
      | id    | provides   | requires   |
      | clock | demo.clock |            |
      | watch |            | demo.clock |
    And the "start" hook of "clock" completes asynchronously
    When the host starts
    Then the "start" hook of "clock" completed before the "start" hook of "watch" was called

  Scenario Outline: A plugin failing in <hook> does not take down the host
    Given the plugins:
      | id        | provides   | requires   |
      | clock     | demo.clock |            |
      | watch     |            | demo.clock |
      | bystander |            |            |
    And the "<hook>" hook of "clock" throws "battery empty"
    When the host starts
    Then the host is running
    And the plugin "clock" is in the state "failed"
    And the host reported a "lifecycle-failure" problem for plugin "clock" mentioning "battery empty"
    And the plugin "watch" is in the state "blocked"
    And the "start" hook of "watch" was not called
    And the plugin "bystander" is in the state "started"

    Examples:
      | hook       |
      | initialize |
      | start      |

  Scenario: A failing stop hook does not prevent the others from shutting down
    Given the plugins:
      | id    | provides   | requires   |
      | clock | demo.clock |            |
      | watch |            | demo.clock |
    And the "stop" hook of "clock" throws "stuck"
    When the host starts
    And the host stops
    And the host is disposed
    Then the host reported a "lifecycle-failure" problem for plugin "clock" mentioning "stuck"
    And the plugin "watch" is in the state "disposed"
    And the "dispose" hook of "clock" was called

  Scenario: A plugin whose entry module cannot be loaded fails
    Given the plugins:
      | id        | provides | requires |
      | ghost     |          |          |
      | bystander |          |          |
    And the entry module of "ghost" does not exist
    When the host starts
    Then the plugin "ghost" is in the state "failed"
    And the host reported an "entry-load-failure" problem for plugin "ghost"
    And the plugin "bystander" is in the state "started"

  @same-host
  Scenario: Two restarts keep both physics providers and a single listener each
    Given the rider and bicycle physics have received masses of 72 and 10 kg
    When both physics providers restart twice in the same host
    And the next ride uses masses of 83 and 8 kg
    Then the original physics providers report 83 and 8 kg with one listener each

  @same-host
  Scenario: A stopped plugin cannot register a service
    Given a language plugin keeps its first context
    When the plugin "language" is stopped
    Then the old language context cannot register a service

  @same-host
  Scenario: A restart does not restore the rights of the old context
    Given a language plugin keeps its first context
    When the language plugin restarts in the same host
    Then the old language context cannot change the new start
    And the old language context cannot register a service

  @same-host
  Scenario: Stopping before the service microtask cancels the queued call
    Given a language plugin keeps its first context
    When a language change is requested just before the provider stops
    Then the stopped handler never runs

  @same-host
  Scenario Outline: A failed <hook> releases every registration
    Given a language plugin fails during "<hook>" after acquiring resources
    When the host starts
    Then the failed language plugin has no active resources

    Examples:
      | hook        |
      | initialize  |
      | beforeStart |
      | start       |

  @same-host
  Scenario: A queued settings write belongs to one start
    Given a language plugin keeps its first context
    When the language plugin stops before its settings write runs
    Then only the restarted language plugin can save its settings

  @same-host
  Scenario: A restarted metric and terrain source write fresh series
    Given the power metric and terrain source are running
    When both data sources restart in the same host
    Then a different trainer supplies 230 watts and the terrain rises by 5 percent

  @same-host
  Scenario: Overlapping stops share one cleanup and leave unrelated plugins running
    Given the plugins:
      | id        | provides   | requires   |
      | clock     | demo.clock |            |
      | watch     |            | demo.clock |
      | bystander |            |            |
    And the "stop" hook of "watch" completes asynchronously
    When the host starts
    And two stops of "clock" overlap
    Then the "stop" hooks were called in the order "watch, clock"
    And the plugin "bystander" is in the state "started"

  @same-host
  Scenario: Concurrent starts of the host initialize providers only once
    Given the plugins:
      | id    | provides   | requires |
      | clock | demo.clock |          |
    And the "initialize" hook of "clock" completes asynchronously
    When two starts of the same host overlap
    Then the lifecycle hooks were called in this order:
      | plugin | hook       |
      | clock  | initialize |
      | clock  | start      |
