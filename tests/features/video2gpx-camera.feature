Feature: Use the reconstructed driving line in a Video2GPX landscape
  Scenario: Follow the camera between frames without moving the mapped road
    Given a reconstructed camera beside a Video2GPX route
    Then the route view follows the camera between poses
    And the video comparison uses the reconstructed position
    And a cut disconnects the camera in both views

  Scenario: Distinguish an automatic fit from an imported path
    Given a reconstructed camera beside a Video2GPX route
    Then the Video2GPX camera label identifies an automatic fit and its coverage

  Scenario: Use a checked frame pose for video projection
    Given a reconstructed camera beside a Video2GPX route
    Then a checked frame refines playback without moving the route or bridging cuts

  Scenario: Play the checked final images after the last F5 anchor
    Given a reconstructed camera beside a Video2GPX route
    Then a local final pose extends playback only inside its shot

  Scenario: Use source timestamps at rounded F5 boundaries
    Given a reconstructed camera beside a Video2GPX route
    Then the first and last frame retain their poses despite rounding

  Scenario: Identify a camera reconstructed from optical flow alone
    Given a reconstructed camera beside a Video2GPX route
    Then the camera label distinguishes visual odometry from legacy fits

  Scenario: Recompute the precise camera path before writing the final GPX
    Given a reconstructed camera beside a Video2GPX route
    Then after route refinement the camera can be rerun before the GPX is written
