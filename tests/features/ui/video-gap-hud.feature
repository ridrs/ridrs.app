@ui
Feature: The video gap in the ride HUD

  Scenario: HUD of a continuous video separates the remaining metres from the skip action
    Then a gap counts down in the middle while skipping is a separate lower left control

  Scenario: HUD of a continuous video defaults to continuing and hides during a pause
    Then the gap can be skipped only after a confirmation that still applies
