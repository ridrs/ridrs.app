@ui
Feature: Check the local tools for a precise Video2GPX camera path
  Scenario: Video2GPX tools - Find the external runtime and keep elevation optional
    Then Video2GPX tools show the Python paths and explain the camera without local elevation

  Scenario: Video2GPX tools - Check the bundled runtime and distinguish local files from route coverage
    Then Video2GPX tools show the bundled camera runtime and count only elevation tiles

  Scenario: Video2GPX tools - A missing version cannot confirm the camera libraries
    Then Video2GPX tools leave unverified camera imports and unreadable elevation data explicit

  Scenario: Video2GPX tools - Locate the inputs after a camera run ends
    Then Video2GPX tools retain the last project's input paths and explain temporary storage
