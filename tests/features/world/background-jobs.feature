Feature: Long work in the background is a job
  A download and the refinement of a route's video run in the background. Each is a job in the
  app state `job.entry` (ADR 0114), by a key its plugin owns: its kind, the name of the route it works
  on, its status and, where the work can tell, its progress. `job.cancel` stops a job that is
  cancellable, `job.dismiss` takes one that is over out of the list. A job's `meta` names the
  offer it is about, so that any plugin finds it again after the page reloads.

  Background:
    Given the ridrs plugins "video-source-scenic, download-ride-package, data-archive-node, storage-media-node, route-download-jobs, video-refine" together with the simulated downloads
    And a test interpolator computes in-between frames

  Scenario: A download is a job with its progress
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"kind":"download","status":"running","cancellable":true,"meta":{"offerId":"video-source-scenic/vg-col-de-pennes"}}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is named after the route offer "video-source-scenic/vg-col-de-pennes"
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" has the progress of the download of "video-source-scenic/vg-col-de-pennes"

  Scenario: Cancelling the job cancels the download
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "job.cancel" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    Then the route offer "video-source-scenic/vg-col-de-pennes" is "fetchable"
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"cancelled","cancellable":false}'

  Scenario: A finished job stays until it is dismissed
    Given the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"done","progress":1,"cancellable":false}'
    When the UI bridge calls "job.dismiss" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    Then there is no job "route-download-jobs:video-source-scenic/vg-col-de-pennes"

  Scenario: A refinement is a job that names its route
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"kind":"refine","status":"running","progress":0.5,"step":{"done":0,"of":1},"cancellable":true,"meta":{"offerId":"video-source-scenic/vg-col-de-pennes"}}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is named after the route offer "video-source-scenic/vg-col-de-pennes"
    When the test interpolator goes on
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"done","progress":1,"cancellable":false}'

  Scenario: Cancelling the job cancels the refinement
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "job.cancel" with '{"key":"video-refine:video-source-scenic/vg-col-de-pennes"}'
    Then the refinement of "video-source-scenic/vg-col-de-pennes" is skipped because "The refinement was cancelled"
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"cancelled","cancellable":false}'

  Scenario: A refinement's job is paused while a ride runs
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And a ride starts
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"paused","cancellable":true}'

  Scenario: A route refined before is no job
    Given the route "video-source-scenic/vg-col-de-pennes" was downloaded and refined
    When the host has started again
    Then the refinement of "video-source-scenic/vg-col-de-pennes" is done with 1 stretch
    And there is no job "video-refine:video-source-scenic/vg-col-de-pennes"
    And there is no job "route-download-jobs:video-source-scenic/vg-col-de-pennes"
