@phase-10
Feature: An HDR video route is shown in HDR
  The video world takes a video's colour from its container, not from the decoded frames: WebKit
  labels decoded VP9 as BT.709 whatever it is. A PQ video with BT.2020 primaries and matrix goes to
  the HDR canvas, where the video world converts it itself; BT.2408's reference white (203 cd/m²)
  is shown as SDR white and brighter light above it (ADR 0091). WebKit decodes AV1 and HEVC to full
  range and says so in the frame, VP9 to limited range: the range comes from the frame where it
  names one, else from the container. The display the video was mastered on and its light levels
  come along, for the native layer on the Mac to map the video as its maker saw it (ADR 0144).

  Scenario: A PQ video is recognised from its container
    Given the test video tagged as PQ with BT.2020 primaries and matrix
    When the video world reads its index
    Then it shows the video on the HDR canvas

  Scenario: The mastering display and light levels of a PQ video are read from its container
    Given the test video tagged as PQ with a mastering display and light levels
    When the video world reads its index
    Then its mastering display has red at 0.68, 0.32, green at 0.265, 0.69, blue at 0.15, 0.06 and white at 0.3127, 0.329
    And its mastering display reaches from 0.005 to 1000 cd/m²
    And its brightest pixel has 1000 cd/m² and its brightest frame 400 cd/m² on average

  Scenario: A PQ video without mastering information has none
    Given the test video tagged as PQ with BT.2020 primaries and matrix
    When the video world reads its index
    Then it has no mastering display and no light levels

  Scenario: A video without colour information stays SDR
    Given the test video without colour information
    When the video world reads its index
    Then it shows the video on the SDR canvas

  Scenario: Reference white is SDR white, highlights are brighter
    Then a PQ signal of 203 cd/m² is shown at 1.00 times SDR white
    And a PQ signal of 1000 cd/m² is shown at more than 4.9 times SDR white

  Scenario: Limited-range white and black of BT.2020 become full white and black
    Then the limited-range code values 235, 128, 128 give R'G'B' 1.000, 1.000, 1.000
    And the limited-range code values 16, 128, 128 give R'G'B' 0.000, 0.000, 0.000

  Scenario Outline: A decoded frame's range comes from the frame where it names one
    Given the test video tagged as PQ with BT.2020 primaries and matrix
    When the video world reads its index
    Then a decoded frame that says <frame> is converted as <converted>

    Examples:
      | frame                | converted     |
      | full range           | full range    |
      | limited range        | limited range |
      | nothing of its range | limited range |
