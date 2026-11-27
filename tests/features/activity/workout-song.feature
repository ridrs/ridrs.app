@structured-workouts @fake-timers
Feature: A tabata with a song follows the song
  The music leads (ADR 0115): the song plays at its own speed and cannot wait. So from the step of
  its lead-in through the tabata the workout does not halt, even when the rider stops pedalling,
  and its steps change on the song's beat: at the end of a step of the song's measured length,
  not at the player's next look on a whole second. The song's player says ahead when the song
  will reach the start of its next interval; the workout begins that interval's step then, so the
  workout follows the song, never the song the workout.

  Background:
    Given the workout player runs with the ridrs plugins "activity-session, workout-player, control-erg, metric-power, metric-cadence, music-driver-ui" and a test device
    And the host has started

  Scenario: Stopping during the song does not halt the workout
    Given the workout "Africa" of a tabata with a song of 10 s lead-in, for the workout player
    And the rider started a ride with the workout "Africa"
    And "test-device" delivered power 300 W and cadence 90 rpm every 1 s for 20 seconds
    When "test-device" delivers power 0 W and cadence 0 rpm every 1 s for 10 more seconds
    Then the workout did not halt

  Scenario: Steps of a song's measured length change on its beat, not on the next whole second
    Given the workout "Measured" of a tabata with a song of 10 s lead-in, 20.5 s work and 9.5 s rest, for the workout player
    And the rider started a ride with the workout "Measured"
    When "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 45 seconds
    Then the workout's steps began at "+0 s, +10 s, +30.5 s, +40 s"

  Scenario: The song says ahead when its next interval starts, and the workout begins it then
    Given the workout "Measured" of a tabata with a song of 10 s lead-in, 20.5 s work and 9.5 s rest, for the workout player
    And the rider started a ride with the workout "Measured"
    And "test-device" delivered power 300 W and cadence 90 rpm every 1 s for 28 seconds
    When the song says its interval at 30.5 s of the song starts at +31.2 s
    And "test-device" delivers power 300 W and cadence 90 rpm every 1 s for 15 more seconds
    Then the workout's steps began at "+0 s, +10 s, +31.2 s, +40.7 s"
