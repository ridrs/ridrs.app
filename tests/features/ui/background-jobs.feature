@ui
Feature: The list of background jobs
  Every background job (ADR 0114) is listed on one page, whatever plugin does it: its kind and
  the name of what it works on, so the rider sees which video gets its in-between frames, its
  status and progress. A job that can be cancelled has Cancel, one that is over has Remove. The
  main menu has an entry to the page while there is a job, with the number of those not yet over.
  The routes waiting for their in-between frames are listed below the one being computed. Every job
  that can be paused has Pause, then Resume, of its own; the global actions at the top have nothing
  about them. The page is off the ride path: buttons, reached with the pointer.

  Here the downloads are simulated and a test interpolator stands in for the Mac's frame rate
  conversion; it stops halfway until told to go on.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-activity-screen, ui-landscape-demo, ui-area-ride, ui-route-profile, video-source-scenic, download-ride-package, data-archive-node, storage-media-node, route-download-jobs, video-refine, ui-jobs" together with the simulated downloads
    And a test interpolator computes in-between frames
    And the test interpolator stops halfway
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: The page names the video that gets its in-between frames
    Then the menu has no entry "Jobs"
    When I press "Ride"
    And I press "Col de Pennes - Climb it twice!"
    And I press "Download"
    Then the jobs entry in the menu counts 1 running job
    When I press "Jobs"
    Then the "jobs" screen is shown
    And the slot "main/menu" contains the contribution "ui-main-menu/menu"
    And the menu entry "Jobs" is the current page
    And the jobs page lists "In-between frames: Col de Pennes - Climb it twice!" as "Stretch 1 of 1 · 50 %"
    And the jobs page lists "Download: Col de Pennes - Climb it twice!" as "Done"

  Scenario: A job is cancelled and removed from the page
    When I press "Ride"
    And I press "Col de Pennes - Climb it twice!"
    And I press "Download"
    And I press "Jobs"
    And I press "Cancel In-between frames: Col de Pennes - Climb it twice!"
    Then the jobs page lists "In-between frames: Col de Pennes - Climb it twice!" as "Cancelled"
    When I press "Remove In-between frames: Col de Pennes - Climb it twice!"
    Then the jobs page does not list "In-between frames: Col de Pennes - Climb it twice!"

  Scenario: The jobs are listed again after the page reloads
    When I press "Ride"
    And I press "Col de Pennes - Climb it twice!"
    And I press "Download"
    And I reload the UI
    And I press "Jobs"
    Then the jobs page lists "In-between frames: Col de Pennes - Climb it twice!" as "Stretch 1 of 1 · 50 %"

  Scenario: The page lists the routes that wait for their in-between frames
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"queued"}'
    Then the jobs entry in the menu counts 2 running jobs
    When I press "Jobs"
    Then the jobs page lists "In-between frames: Col de Pennes - Climb it twice!" as "Stretch 1 of 1 · 50 %"
    And the jobs page lists "In-between frames: Source de la Drôme - 1 - Col de Prémol" as "Waiting"

  Scenario: The rider pauses one job on the page and resumes it
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-source-1","option":"package"}'
    And the job "video-refine:video-source-scenic/vg-source-1" is '{"status":"queued"}'
    Then the global actions show no in-between frames
    When I press "Jobs"
    And I press "Pause In-between frames: Col de Pennes - Climb it twice!"
    Then the jobs page lists "In-between frames: Col de Pennes - Climb it twice!" as "Paused"
    And the jobs page lists "In-between frames: Source de la Drôme - 1 - Col de Prémol" as "Stretch 1 of 1 · 50 %"
    When the test interpolator works again at once
    Then the jobs page lists "In-between frames: Source de la Drôme - 1 - Col de Prémol" as "Done"
    When I press "Resume In-between frames: Col de Pennes - Climb it twice!"
    Then the jobs page lists "In-between frames: Col de Pennes - Climb it twice!" as "Done"
    And the jobs page offers no "Pause" button

  Scenario: A download is paused and resumed on the page
    Given the simulated downloads stop halfway
    When the UI bridge calls "route.fetch" with '{"key":"video-source-scenic/vg-col-de-pennes","option":"package"}'
    And the job "route-download-jobs:video-source-scenic/vg-col-de-pennes" is '{"status":"running"}'
    And I press "Jobs"
    And I press "Pause Download: Col de Pennes - Climb it twice!"
    Then the jobs page lists "Download: Col de Pennes - Climb it twice!" as "Paused"
    When the simulated download goes on
    And I press "Resume Download: Col de Pennes - Climb it twice!"
    Then the jobs page lists "Download: Col de Pennes - Climb it twice!" as "Done"
