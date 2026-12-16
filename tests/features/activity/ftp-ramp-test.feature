@structured-workouts @fake-timers
Feature: A ramp test ends when the rider can no longer hold it, and shows the FTP meanwhile
  A workout marked as an FTP ramp test (`test`, ADR 0173) is a workout and a script at once: its
  steps are an ordinary workout, its ramp begins at the step the mark names. From the ramp's first
  step on, the FTP test of the ride (app state `ride.ftp-test`, derived by `ftp-detection`, ADR
  0172) shows the FTP the rider would have if they stopped now: 0.75 × the maximal aerobic power,
  interpolated by Kuipers from the time the rider held the step they are in. The workout player
  ends the ramp when the rider can no longer hold it: when the workout would halt (ADR 0113), or
  after 5 s below 80 % of the step's target. It does not wait for the rider to come back but goes
  on at once with the first step after the ramp. The time below the target does not count; the
  result stays. A result above the ride's FTP is a new FTP. A staircase without the mark is no
  test: it halts and eases back in as every workout does.

  Background:
    Given the workout "Ramp" for the workout player:
      | duration | target |
      | 2 min    | 100 W  |
      | 1 min    | 150 W  |
      | 1 min    | 170 W  |
      | 1 min    | 190 W  |
      | 1 min    | 210 W  |
      | 1 min    | 230 W  |
      | 1 min    | 250 W  |
      | 1 min    | 270 W  |
      | 5 min    | 100 W  |
    And the workout "Ramp" is an FTP ramp test from its step 2
    And the workout player runs with the ridrs plugins "activity-session, workout-player, control-erg, metric-power, metric-cadence, ftp-detection" and a test device

  Scenario: Before the ramp the FTP test waits for it
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 100 W and cadence 90 rpm every 1 s for 60 seconds
    Then the ramp of the FTP test is "before" of 7 steps, without an estimate

  Scenario: In the ramp the estimate rises with the time held
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 130 seconds
    Then the ramp of the FTP test is "running" in step 1 with a MAP of 133.3 W and an estimate of 100 W
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 200 more seconds
    Then the ramp of the FTP test is "running" in step 4 with a MAP of 200 W and an estimate of 150 W
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 15 more seconds
    Then the ramp of the FTP test is "running" in step 4 with a MAP of 205 W and an estimate of 154 W
    And the FTP test has no new FTP

  Scenario: Stopping ends the ramp at once: the workout goes on with the cool-down
    The ramp does not halt and wait. The cool-down that follows does, as every workout does while
    the rider stands still.
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 30 more seconds
    Then the workout went from step 5 on to step 9 at "+332.25 s"
    And the workout's halt was:
      | at       | halt    |
      | +333 s   | running |
      | +333.5 s | halted  |
    And the ramp of the FTP test is "ended" in step 4 with a MAP of 200.3 W and an estimate of 150 W
    And the FTP test has the new FTP 150 W by "ramp" from 200.3 W

  Scenario: Pedalling below 80 % of the target for 5 s ends the ramp, as without ERG
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And "test-device" delivers power 120 W and cadence 90 rpm every 1 s for 20 more seconds
    Then the workout went from step 5 on to step 9 at "+336.25 s"
    And the ramp of the FTP test is "ended" in step 4 with a MAP of 200.3 W and an estimate of 150 W

  Scenario: Skipping a step of the ramp ends it
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And the rider asks the workout player for the next step
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 30 more seconds
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200 W and an estimate of 150 W

  Scenario: Finishing the ride ends the ramp
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And the rider ends the ride
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200 W and an estimate of 150 W
    And the FTP test has the new FTP 150 W by "ramp" from 200 W

  Scenario: A result not above the ride's FTP is no new FTP
    Given the host has started
    And the next ride is ridden with an FTP of 160 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And the rider ends the ride
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200 W and an estimate of 150 W
    And the FTP test has no new FTP

  Scenario: Switching into the ramp test during a ride tracks its ramp and keeps the result across a cool-down workout
    Given the workout "Easy pre-ride" for the workout player:
      | duration | target |
      | 10 min   | 100 W  |
    And the workout "Cool-down" for the workout player:
      | duration | target |
      | 10 min   | 90 W   |
    And the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Easy pre-ride"
    When "test-device" delivers power 100 W and cadence 90 rpm every 1 s for 60 seconds
    Then the FTP test has no ramp
    When the rider switches the ride's workout to "Ramp"
    Then the ramp of the FTP test is "before" of 7 steps, without an estimate
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 more seconds
    Then the ramp of the FTP test is "running" in step 4 with a MAP of 200 W and an estimate of 150 W
    When "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 30 more seconds
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200.3 W and an estimate of 150 W
    When the rider switches the ride's workout to "Cool-down"
    And "test-device" delivers power 90 W and cadence 85 rpm every 1 s for 60 more seconds
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200.3 W and an estimate of 150 W
    And the FTP test has the new FTP 150 W by "ramp" from 200.3 W

  Scenario: Clearing the workout during a running ramp test ends the ramp and keeps its result
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And the rider clears the ride's workout
    And "test-device" delivers power 90 W and cadence 85 rpm every 1 s for 30 more seconds
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200 W and an estimate of 150 W
    And the FTP test has the new FTP 150 W by "ramp" from 200 W

  Scenario: A staircase without the mark is no test: it halts as every workout does
    Given the workout "Staircase" for the workout player:
      | duration | target |
      | 1 min    | 150 W  |
      | 1 min    | 170 W  |
      | 1 min    | 190 W  |
      | 1 min    | 210 W  |
      | 1 min    | 230 W  |
      | 5 min    | 100 W  |
    And the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Staircase"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 90 seconds
    And "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 10 more seconds
    Then the FTP test has no ramp
    And the workout's halt was:
      | at       | halt   |
      | +93 s    | halted |

  Scenario Outline: The built-in ramp test starts from the FTP and rises by 20 W each minute
    The result of a ramp test depends on how steep the ramp rises: 20 W per minute for every rider
    and every test, so that two tests compare. Where it starts only sets how long it lasts: at half
    the FTP, and no lower than 12 steps below the expected maximal power (the FTP / 0.75), so that
    a strong rider does not ride ten minutes of steps below the warm-up; rounded down to 10 W.
    Then the built-in workout "ftp-ramp-test" for an FTP of <ftp> W has:
      | part     | steps      |
      | warm-up  | <warm-up>  |
      | openers  | <openers>  |
      | ramp     | <ramp>     |
      | cooldown | <cooldown> |

    Examples:
      | ftp | warm-up                            | openers                                                      | ramp                                  | cooldown              |
      | 180 | 5 min 81 W to 108 W, 3 min 108 W   | 15 s 198 W, 45 s 90 W, 15 s 198 W, 45 s 90 W, 1 min 90 W     | 26 steps of 1 min from 90 W to 590 W  | 10 min 90 W to 63 W   |
      | 245 | 5 min 110 W to 147 W, 3 min 147 W  | 15 s 270 W, 45 s 123 W, 15 s 270 W, 45 s 123 W, 1 min 123 W  | 26 steps of 1 min from 120 W to 620 W | 10 min 123 W to 86 W  |
      | 400 | 5 min 180 W to 240 W, 3 min 240 W  | 15 s 440 W, 45 s 200 W, 15 s 440 W, 45 s 200 W, 1 min 200 W  | 26 steps of 1 min from 290 W to 790 W | 10 min 200 W to 140 W |
