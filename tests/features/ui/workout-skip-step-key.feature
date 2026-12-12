@ui @training @structured-workouts @fake-timers
Feature: S skips the step of the workout
  During a ride with a workout, S skips the step the rider is in, anywhere on the activity screen,
  as + and - change the target or the gear: the workout widget asks the workout player for the
  next step (`workout.next-step-requested`), and the player decides. The request is the rider's
  input, so the recording holds it and a replay gives the same steps. With a modifier, such as
  Command-S, or typed into a text field, S skips nothing.

  Here the workout is 20 s at 200 W, 10 s from 150 W to 250 W and 10 s of free ride.

  Background:
    Given the ridrs plugins "activity-session, recording-session, workout-player, control-erg, ui-main-screen, ui-activity-screen, ui-hud, ui-widget-workout, profile-local" together with a test device plugin "test-device"
    And the memory storage is used
    And the athlete profile on this device holds an FTP of 250 W and a weight of 72 kg
    And the workout "Short" for the workout player:
      | duration | target         |
      | 20 s     | 200 W          |
      | 10 s     | 150 W to 250 W |
      | 10 s     | free ride      |
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: S skips the step, the recording holds it, and a replay gives the same steps
    When the rider starts a ride with the workout "Short"
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    And the workout HUD shows the step "1/3"
    And I press the key "s"
    And "test-device" delivers only power 200 W every 0.25 s for 20 more seconds
    Then the workout's steps began at "+0 s, +5 s, +15 s"
    And the workout HUD shows the step "3/3"
    When I press "Finish ride"
    Then the recording holds the rider's "workout.next-step-requested" as an input at "+5 s"
    When the recording is replayed
    Then the replay is identical
    And the replay compared every "workout.step-changed" event of the ride, and there was at least one

  Scenario: Command-S skips nothing
    When the rider starts a ride with the workout "Short"
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    And the workout HUD shows the step "1/3"
    And I press the key "s" with Command
    And "test-device" delivers only power 200 W every 0.25 s for 20 more seconds
    Then the workout's steps began at "+0 s, +20 s"
