@structured-workouts @fake-timers
Feature: A built-in workout at a chosen length rides and replays as any workout
  A template becomes an ordinary workout before the ride (ADR 0174): the ride, its recording and
  its replay know nothing of templates. The workout of the ride is the template resolved at the
  chosen length, with the athlete's FTP.

  Background:
    Given the workout player rides with the ridrs physics plugins, the trainer load, the recorder and the memory storage
    And the built-in workout "vo2max-4x4" at 30 min with an FTP of 250 W for the workout player

  Scenario: The ride follows the resolved workout and its replay is identical
    Given the host has started
    When the rider starts a ride with the workout "vo2max-4x4"
    And "test-device" delivers only power 200 W every 0.25 s for 40 seconds
    And "test-ui" publishes "activity.finish-requested" through the UI bridge
    Then the workout "vo2max-4x4" lasts 30 min
    When the recording is replayed
    Then the replay is identical
    And the replay compared every "trainer.target-power" event of the ride, and there was at least one
