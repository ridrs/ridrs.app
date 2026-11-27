@workout
Feature: Repeats can skip their last rest, and a tabata is a repeat of its own
  A counted repeat may leave out its last step in its last round: the rest before what follows.
  A tabata is such a repeat: 8 rounds of 20 s work with 10 s rest between them, 3:50 in all.
  A tabata may have a song of the public catalog of ridrs Workouts. The song plays its lead-in,
  the time up to its first work interval, before the tabata starts, so the song's intervals and
  the tabata's run in sync. The music leads: a song always plays from its start, so a tabata with
  less time before it than its lead-in gets a lead-in step that makes up the rest. Formats without a skipped last rest get one round fewer and the last round's steps without
  the rest.

  Scenario: A repeat leaves out its last rest
    Given a workout "3×1 min" built from these steps:
      | id  | duration                 | target |
      | 1   | 5 min                    | 50 %   |
      | 2   | 3× without the last rest |        |
      | 2.1 | 1 min                    | 120 %  |
      | 2.2 | 30 s                     | 40 %   |
      | 3   | 5 min                    | 50 %   |
    When the workout's timeline is made
    Then the timeline lasts 14:00, not estimated
    And the timeline has these segments:
      | step | round | starts | lasts | estimated |
      | 1    |       | 0:00   | 5:00  | no        |
      | 2.1  | 1/3   | 5:00   | 1:00  | no        |
      | 2.2  | 1/3   | 6:00   | 0:30  | no        |
      | 2.1  | 2/3   | 6:30   | 1:00  | no        |
      | 2.2  | 2/3   | 7:30   | 0:30  | no        |
      | 2.1  | 3/3   | 8:00   | 1:00  | no        |
      | 3    |       | 9:00   | 5:00  | no        |

  Scenario: A tabata is 8 × 20 s work with 10 s rest between
    Given a workout "Tabata" of a 10 min warm-up, a tabata and a 5 min cool-down
    When the workout's timeline is made
    Then the timeline lasts 18:50, not estimated
    And the tabata has 8 work segments of 0:20 and 7 rest segments of 0:10

  Scenario: A tabata's song starts its lead-in before the tabata
    Given a workout "Tabata" of a 10 min warm-up, a tabata with a song of 10 s lead-in and a 5 min cool-down
    When the workout's timeline is made
    Then the song starts at 9:50, 0:00 into it, and the tabata from 10:00 to 13:50

  Scenario: A tabata at the start gets a lead-in step, and its song plays from its start
    Given a workout "Tabata" of a tabata with a song of 10 s lead-in and a 5 min cool-down
    When the workout's timeline is made
    Then the song starts at 0:00, 0:00 into it, and the tabata from 0:10 to 4:00
    And the timeline lasts 9:00, not estimated

  Scenario: A song's measured pattern sets the tabata's lengths
    Given a workout "Tabata" of a tabata with a song of 21 s work, 9 s rest and 6 rounds
    When the workout's timeline is made
    Then the timeline lasts 3:01, not estimated

  Scenario: A format without a skipped rest gets one round fewer and the last work
    Given a workout "Tabata" of a 10 min warm-up, a tabata and a 5 min cool-down
    When the workout is written for formats without a skipped rest
    Then its steps are "warm-up, 7× (work, rest), work, cool-down"
    And the workout's timeline still lasts 18:50
