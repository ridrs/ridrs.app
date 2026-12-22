Feature: Long work in the background is a job
  A download and the refinement of a route's video run in the background. Each is a job in the
  app state `job.entry` (ADR 0114), by a key its plugin owns: its kind, the name of the route it works
  on, its status and, where the work can tell, its progress. `job.cancel` stops a job that is
  cancellable, `job.dismiss` takes one that is over out of the list. A job whose `pause` says so is
  paused on its own with `job.pause` and goes on with `job.resume`. A job's `meta` names the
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

  @package-reload
  Scenario: Cancelling a download after reloading the page stops the original transfer
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" has the progress of the download of "video-source-scenic/vg-col-de-pennes"
    When the host has started again
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" has the progress of the download of "video-source-scenic/vg-col-de-pennes"
    When the UI bridge calls "job.cancel" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"cancelled","cancellable":false}'
    And the only package request was cancelled

  @package-reload
  Scenario: A download that finishes after reload imports the package once
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" has the progress of the download of "video-source-scenic/vg-col-de-pennes"
    When the host has started again
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" has the progress of the download of "video-source-scenic/vg-col-de-pennes"
    When the simulated download goes on
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"done","progress":1,"cancellable":false}'
    And the package was requested only once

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

  Scenario: A route that waits for its refinement is a job before its turn
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    Then the job "video-refine:video-source-scenic/vg-source-1" is '{"kind":"refine","status":"queued","step":{"done":0,"of":1},"cancellable":true,"pause":"pausable","meta":{"offerId":"video-source-scenic/vg-source-1"}}'
    And the job "video-refine:video-source-scenic/vg-source-1" is named after the route offer "video-source-scenic/vg-source-1"

  Scenario: Cancelling a job that waits takes its route out of the queue
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"queued"}'
    And the UI bridge calls "job.cancel" with '{"key":"video-refine:video-source-scenic/vg-source-1"}'
    Then the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"cancelled","cancellable":false}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'

  Scenario: A route refined before does not wait behind another
    Given the route "video-source-scenic/vg-col-de-pennes" was downloaded and refined
    And the test interpolator stops halfway
    When the host has started again
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"running"}'
    And the UI bridge calls "video.refine" with '{"key":"video-source-scenic/vg-col-de-pennes","action":"start"}'
    Then the refinement of "video-source-scenic/vg-col-de-pennes" is done with 1 stretch
    And there is no job "video-refine:video-source-scenic/vg-col-de-pennes"

  Scenario: A paused refinement lets the next route have its turn and goes on when it is resumed
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"queued"}'
    And the UI bridge calls "job.pause" with '{"key":"video-refine:video-source-scenic/vg-col-de-pennes"}'
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"paused","pause":"paused","cancellable":true}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"running","pause":"pausable"}'
    When the test interpolator works again at once
    Then the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"done"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"paused"}'
    When the UI bridge calls "job.resume" with '{"key":"video-refine:video-source-scenic/vg-col-de-pennes"}'
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"done","progress":1,"cancellable":false}'

  Scenario: A route that waits is paused without touching the one that is refined
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"queued"}'
    And the UI bridge calls "job.pause" with '{"key":"video-refine:video-source-scenic/vg-source-1"}'
    Then the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"paused","pause":"paused"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    When the test interpolator goes on
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"done"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"paused"}'
    And the test interpolator was asked for 1 stretches
    When the UI bridge calls "job.resume" with '{"key":"video-refine:video-source-scenic/vg-source-1"}'
    Then the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"done"}'

  Scenario: A paused refinement can be cancelled
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "job.pause" with '{"key":"video-refine:video-source-scenic/vg-col-de-pennes"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"paused"}'
    And the UI bridge calls "job.cancel" with '{"key":"video-refine:video-source-scenic/vg-col-de-pennes"}'
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"cancelled","cancellable":false}'

  Scenario: The rider's pause of a refinement outlasts a ride
    Given the test interpolator stops halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "job.pause" with '{"key":"video-refine:video-source-scenic/vg-col-de-pennes"}'
    And a ride starts
    And the ride ends
    Then the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"paused","pause":"paused"}'
    And the test interpolator was asked for 1 stretches

  Scenario: A download is paused and goes on in the quality it was started in
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"running","pause":"pausable"}'
    And the UI bridge calls "job.pause" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"paused","pause":"paused","cancellable":true}'
    And the route offer "video-source-scenic/vg-col-de-pennes" is "fetchable"
    When the simulated download goes on
    And the UI bridge calls "job.resume" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"done","progress":1,"cancellable":false}'
    And the route "video-source-scenic/vg-col-de-pennes" was downloaded in the quality "package" each of 2 times

  Scenario: A paused download can be cancelled
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "job.pause" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"paused"}'
    And the UI bridge calls "job.cancel" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"cancelled","cancellable":false}'

  Scenario: A paused download that is started again on its route is the same job
    Given the simulated downloads stop halfway
    And the host has started
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "job.pause" with '{"key":"route-download-jobs:video-source-scenic/vg-col-de-pennes"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"paused"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    Then the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"running","pause":"pausable"}'
