@phase-7
Feature: The presented state at a render time
  The presentation shows the physics 150 ms in the past, interpolated between the two
  neighbouring steps. It never predicts and never blends discrete values.

  Background:
    Given the presentation receives a batch of session "s1":
      | step | at       | speed | distance | gradient |
      | 100  | +1000 ms | 5.00  | 10.00    | 0        |
      | 101  | +1010 ms | 5.10  | 10.05    | 5        |
      | 102  | +1020 ms | 5.20  | 10.10    | 5        |

  Scenario Outline: The frame at <frame> (<case>)
    Then the frame at "<frame>" presents step <step> with a speed of <speed> m/s, a distance of <distance> m and a gradient of <gradient> % "<basis>"

    Examples:
      | case                  | frame    | step | speed | distance | gradient | basis        |
      | at a step             | +1150 ms | 100  | 5.00  | 10.00    | 0        | exact        |
      | between two steps     | +1154 ms | 100  | 5.04  | 10.02    | 0        | interpolated |
      | after a gradient jump | +1166 ms | 101  | 5.16  | 10.08    | 5        | interpolated |
      | ahead of the physics  | +1180 ms | 102  | 5.20  | 10.10    | 5        | held         |

  Scenario: A batch up to 100 ms late still moves the picture
    # The batch after step 102 is 100 ms overdue: the turn that delivers it ran late, behind the
    # once-a-second work on the same thread. The picture still moves between two steps.
    Then the frame at "+1168 ms" presents step 101 with a speed of 5.18 m/s, a distance of 10.09 m and a gradient of 5 % "interpolated"

  Scenario: Before the first sample there is nothing to present
    Then the frame at "+1140 ms" presents nothing

  Scenario: A new session starts a new history
    When the presentation receives a batch of session "s2":
      | step | at       | speed | distance | gradient |
      | 0    | +5000 ms | 0.00  | 0.00     | 0        |
    Then the frame at "+1166 ms" presents nothing
    And the frame at "+5150 ms" presents step 0 with a speed of 0.00 m/s, a distance of 0.00 m and a gradient of 0 % "exact"

  Scenario: A gap is never interpolated
    When the presentation receives a batch of session "s1":
      | step | at       | speed | distance | gradient |
      | 110  | +1100 ms | 6.00  | 10.60    | 5        |
    Then the frame at "+1200 ms" presents step 102 with a speed of 5.20 m/s, a distance of 10.10 m and a gradient of 5 % "held"

  Scenario: The history keeps two seconds
    When the presentation receives a batch of session "s1":
      | step | at       | speed | distance | gradient |
      | 103  | +1030 ms | 5.30  | 10.15    | 5        |
    And the presentation receives a batch of session "s1":
      | step | at       | speed | distance | gradient |
      | 400  | +4000 ms | 9.00  | 30.00    | 0        |
    Then the frame at "+1153 ms" presents nothing
    And the frame at "+4150 ms" presents step 400 with a speed of 9.00 m/s, a distance of 30.00 m and a gradient of 0 % "exact"
    And the presented states are read-only
