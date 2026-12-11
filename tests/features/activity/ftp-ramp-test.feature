@structured-workouts @fake-timers
Feature: A ramp test shows the FTP the rider would have if they stopped now
  A workout whose steps rise by the same amount at the same length, at least five of them, is a
  ramp (ADR 0172). From its first step on, the FTP test of the ride (app state `ride.ftp-test`,
  derived by `ftp-detection`) shows the FTP the rider would have if they stopped now: 0.75 × the
  maximal aerobic power, interpolated by Kuipers from the time the rider held the step they are
  in: MAP = the step before + the increment × the share of the step held. Before the ramp's first
  step the step before counts as one increment below it. The ramp ends when the workout halts in
  a ramp step, when the rider skips a step of it, when the ride is paused or finished, or after
  5 s below 80 % of the step's target; the time below the target does not count. Its result then
  stays. A result above the ride's FTP is a new FTP.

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

  Scenario: The workout's halt ends the ramp, and its result stays
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 30 more seconds
    Then the workout's halt was:
      | at        | halt    |
      | +332 s    | running |
      | +332.25 s | halted  |
    And the ramp of the FTP test is "ended" in step 4 with a MAP of 200.3 W and an estimate of 150 W
    And the FTP test has the new FTP 150 W by "ramp" from 200.3 W

  Scenario: Pedalling below 80 % of the target for 5 s ends the ramp, as without ERG
    Given the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Ramp"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 330 seconds
    And "test-device" delivers power 120 W and cadence 90 rpm every 1 s for 20 more seconds
    Then the ramp of the FTP test is "ended" in step 4 with a MAP of 200.3 W and an estimate of 150 W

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

  Scenario: Steps that rise unevenly are no ramp
    Given the workout "Pyramid" for the workout player:
      | duration | target |
      | 1 min    | 150 W  |
      | 1 min    | 170 W  |
      | 1 min    | 200 W  |
      | 1 min    | 210 W  |
      | 1 min    | 260 W  |
    And the host has started
    And the next ride is ridden with an FTP of 140 W
    And the rider started a ride with the workout "Pyramid"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 120 seconds
    Then the FTP test has no ramp

  Scenario: The built-in ramp test rises by 6 % FTP each minute after a warm-up with two openers
    Then the built-in workout "ftp-ramp-test" for an FTP of 245 W has:
      | part     | steps                                                      |
      | warm-up  | 5 min 110 W to 147 W, 3 min 147 W                          |
      | openers  | 15 s 270 W, 45 s 123 W, 15 s 270 W, 45 s 123 W, 1 min 123 W |
      | ramp     | 26 steps of 1 min from 123 W to 490 W                      |
      | cooldown | 10 min 123 W to 86 W                                       |
