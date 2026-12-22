@ui @training
Feature: The workout in the HUD
  During a ride with a workout the HUD shows where the rider is in it (structured-workouts.md,
  section 11a), in a glass panel at the top left: the workout's name alone as its header; below it
  the workout's steps and repeated blocks as a list. Outer repeats that wrap inner repeats are
  unwrapped, so repeat blocks nest at most one level deep. Each 1-level repeat block has a
  continuous spine bar along its left edge, a block header row with its total length on the left
  and its count ("5×") on the right before and after it, its remaining block countdown and current
  round ("3/5") while active, and one round's steps inside (kept expanded and dimmed once the repeat
  block is done). Each step is a pill row with a rounded left cap in its zone's colour, its length
  on the left and its target (watts) on the right; the step being ridden is larger, showing its time
  left on the left, its target on the right, its zone's glow and an L-shaped progress bar filling
  along its bottom edge. The workout's cues show for their duration in the middle of the screen,
  where a pause shows, and not during one; 3-2-1 shows in place of the time left before a step
  changes. Below the list, a footer shows the step the ride is in ("5/10") at its left, the time
  left in the workout in its middle and the workout's intensity ("100 %") at its right. The widget
  reads `activity.state-changed`, `activity.athlete`, `workout.step-changed`,
  `workout.finished`, `workout.intensity-changed`, `workout.halt-changed` and the clock of the
  frames; it takes no focus, and asks only for the next step when the rider presses S
  (workout-skip-step-key.feature). Without a workout it does not show.

  Here the scenarios publish those events directly, as the workout player does; the workout is
  5 times (4 minutes at 288 W with 95–105 rpm, 4 minutes at 125 W) for an athlete with an FTP of 250 W,
  where a scenario says so with a warm-up of 10 minutes at 150 W before and a cool-down of 10 minutes
  at 100 W after.

  Background:
    Given the ridrs plugins "ui-main-screen, ui-activity-screen, ui-hud, ui-widget-workout, ui-settings" for the workout HUD

  Scenario: The HUD shows the active block countdown and round in the block header, and the step time left and target in the step row
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 133 seconds go by
    Then the workout HUD shows the name "VO2max 5×4" alone as its header
    And the workout HUD shows "5/10 21:47 100 %" as its footer, below the last step
    And the workout HUD shows the time left in the workout in the middle of its footer
    And the workout HUD shows the active block header "21:47 3/5"
    And the workout HUD shows the current step "1:47 288 W" on one line
    And the workout HUD shows the time left "1:47"
    And the workout HUD reads the time left as "1:47 left"
    And the workout HUD shows the bar at 55 %

  Scenario: The HUD sits at the top left, below the window's own buttons
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    Then the workout HUD sits at the top left, below the window's own buttons

  Scenario: A repeat block shows its header and one round's steps, with a spine bar grouping its steps
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    Then the workout HUD lists the entries
      | kind   | state   | left  | right |
      | repeat | active  | 24:00 | 3/5   |
      | step   | current | 4:00  | 288 W |
      | step   | coming  | 4 min | 125 W |
    And each active or upcoming repeat block groups its header and steps along a left spine bar
    And the workout HUD shows no zones
    And the workout HUD offers nothing to focus

  Scenario: Before, during and after a repeat block between warm-up and cool-down
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" with a warm-up and a cool-down starts for an athlete with an FTP of 250 W
    Then the workout HUD lists the entries
      | kind   | state  | left   | right |
      | step   | coming | 10 min | 150 W |
      | repeat | coming | 40 min | 5×    |
      | step   | coming | 4 min  | 288 W |
      | step   | coming | 4 min  | 125 W |
      | step   | coming | 10 min | 100 W |
    When the workout player reports step 1 of the workout
    Then the workout HUD shows the current step "10:00 150 W" on one line
    When the workout player reports step 2 of the workout
    Then the workout HUD shows the step "2/12"
    And the workout HUD lists the entries
      | kind   | state   | left   | right |
      | step   | done    | 10 min | 150 W |
      | repeat | active  | 40:00  | 1/5   |
      | step   | current | 4:00   | 288 W |
      | step   | coming  | 4 min  | 125 W |
      | step   | coming  | 10 min | 100 W |
    When the workout player reports step 11 of the workout
    Then the workout HUD lists the entries
      | kind   | state   | left   | right |
      | step   | done    | 10 min | 150 W |
      | repeat | active  | 4:00   | 5/5   |
      | step   | done    | 4 min  | 288 W |
      | step   | current | 4:00   | 125 W |
      | step   | coming  | 10 min | 100 W |
    When the workout player reports step 12 of the workout
    Then the workout HUD shows the current step "10:00 100 W" on one line
    And the workout HUD lists the entries
      | kind   | state   | left   | right |
      | step   | done    | 10 min | 150 W |
      | repeat | done    | 40 min | 5×    |
      | step   | done    | 4 min  | 288 W |
      | step   | done    | 4 min  | 125 W |
      | step   | current | 10:00  | 100 W |
    And each step of the workout HUD carries a left zone cap in its zone's colour

  Scenario: Nested repeats unwrap outer repeats and keep earlier entries visible at the end of the workout
    Given the workout HUD is shown
    And a ride with the nested workout "Over-Under & Micro-Bursts" starts for an athlete with an FTP of 250 W
    When the workout player reports step 15 of the workout
    And 8 seconds go by
    Then the workout HUD has no nested repeat blocks
    And the workout HUD lists the entries
      | kind   | state   | left       | right |
      | step   | done    | 2 min      | 238 W |
      | repeat | done    | 1 min 50 s | 4×    |
      | step   | done    | 20 s       | 350 W |
      | step   | done    | 2 min      | 138 W |
      | step   | done    | 2 min      | 238 W |
      | repeat | active  | 0:42       | 3/4   |
      | step   | current | 0:12       | 350 W |
      | step   | coming  | 10 s       | 125 W |
      | step   | coming  | 2 min      | 138 W |
      | step   | coming  | 4 min      | 110 W |
    When the workout player reports step 17 of the workout
    Then the workout HUD lists the entries
      | kind   | state   | left       | right |
      | step   | done    | 2 min      | 238 W |
      | repeat | done    | 1 min 50 s | 4×    |
      | step   | done    | 20 s       | 350 W |
      | step   | done    | 2 min      | 138 W |
      | step   | done    | 2 min      | 238 W |
      | repeat | active  | 0:20       | 4/4   |
      | step   | current | 0:20       | 350 W |
      | step   | coming  | 2 min      | 138 W |
      | step   | coming  | 4 min      | 110 W |
    When the workout player reports step 19 of the workout
    Then the workout HUD lists the entries
      | kind   | state   | left       | right |
      | step   | done    | 2 min      | 238 W |
      | repeat | done    | 1 min 50 s | 4×    |
      | step   | done    | 20 s       | 350 W |
      | step   | done    | 2 min      | 138 W |
      | step   | done    | 2 min      | 238 W |
      | repeat | done    | 1 min 50 s | 4×    |
      | step   | done    | 20 s       | 350 W |
      | step   | done    | 2 min      | 138 W |
      | step   | current | 4:00       | 110 W |

  Scenario: The current step shows in the colour of its zone
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    Then the workout HUD shows the current step in zone 5
    When the workout player reports step 6 of the workout
    Then the workout HUD shows the current step in zone 1

  Scenario: Without an FTP the HUD shows watts without zones
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete without an FTP
    When the workout player reports step 5 of the workout
    Then the workout HUD shows the active block header "24:00 3/5"
    And the workout HUD shows the current step "4:00 288 W" on one line
    And the workout HUD shows the current step in no zone

  Scenario: A pause holds the step and the ride goes on from there
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 60 seconds go by
    And the workout ride is paused
    And 90 seconds go by
    Then the workout HUD shows the time left "3:00"
    And the workout HUD shows the active block header "23:00 3/5"
    When the workout ride goes on
    And 30 seconds go by
    Then the workout HUD shows the time left "2:30"
    And the workout HUD shows the active block header "22:30 3/5"

  Scenario: A cue shows for its duration
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 20 seconds go by
    Then the workout HUD shows no note
    When 15 seconds go by
    Then the workout HUD shows the note "Stay seated, spin it out"
    And the note shows in the middle of the screen, outside the workout HUD
    And the workout note has an even frame in the zone colour
    When 15 seconds go by
    Then the workout HUD shows no note

  Scenario: A pause has the middle of the screen to itself
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 35 seconds go by
    Then the workout HUD shows the note "Stay seated, spin it out"
    When the workout ride is paused
    Then the workout HUD shows no note
    When the workout ride goes on
    Then the workout HUD shows the note "Stay seated, spin it out"

  Scenario: 3-2-1 before the step changes
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 236 seconds go by
    Then the workout HUD counts nothing down
    When 1 second goes by
    Then the workout HUD counts down "3"
    When 1 second goes by
    Then the workout HUD counts down "2"
    When 1 second goes by
    Then the workout HUD counts down "1"
    When the workout player reports step 6 of the workout
    Then the workout HUD counts nothing down
    And the workout HUD shows the active block header "20:00 3/5"
    And the workout HUD shows the current step "4:00 125 W" on one line

  Scenario: The step and the workout's intensity show as a footer below the list
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    Then the workout HUD shows "5/10 24:00 100 %" as its footer, below the last step
    When the workout's intensity changes to 110 %
    Then the workout HUD shows "5/10 24:00 110 %" as its footer, below the last step
    And the workout HUD shows the current step "4:00 317 W" on one line
    And the workout HUD shows the current step in zone 6
    And the workout HUD lists the entries
      | kind   | state   | left  | right |
      | repeat | active  | 24:00 | 3/5   |
      | step   | current | 4:00  | 317 W |
      | step   | coming  | 4 min | 138 W |

  Scenario: The intensity of an earlier ride is not this ride's
    Given the workout HUD is shown
    And the workout's intensity changed to 120 % in an earlier ride
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    Then the workout HUD shows "5/10 24:00 100 %" as its footer, below the last step

  Scenario: Without a workout nothing shows
    Given the workout HUD is shown
    And a ride without a workout starts
    Then the workout HUD is not shown

  Scenario: A step of an earlier ride is not taken for this one
    Given the workout HUD is shown
    And the workout player reported step 5 of the workout in an earlier ride
    When a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    Then the workout HUD shows the step "0/10"
    And the workout HUD lists the entries
      | kind   | state  | left   | right |
      | repeat | coming | 40 min | 5×    |
      | step   | coming | 4 min  | 288 W |
      | step   | coming | 4 min  | 125 W |

  Scenario: After the workout it says so
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 10 of the workout
    And the workout player reports the workout finished
    Then the workout HUD says "Workout done"
    And the workout HUD shows the name "VO2max 5×4"

  Scenario: In German
    Given the rider speaks German
    And the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 133 seconds go by
    Then the workout HUD lists the entries
      | kind   | state   | left   | right |
      | repeat | active  | 21:47  | 3/5   |
      | step   | current | 1:47   | 288 W |
      | step   | coming  | 4 Min. | 125 W |
    And the workout HUD shows "5/10 21:47 100 %" as its footer, below the last step
    And the workout HUD reads the time left as "noch 1:47"
    When the workout player reports the workout finished
    Then the workout HUD says "Workout geschafft"

  Scenario: While the workout halts, the step's time stands and the middle of the screen says how to go on
    Given the workout HUD is shown
    And a ride with the workout "VO2max 5×4" starts for an athlete with an FTP of 250 W
    When the workout player reports step 5 of the workout
    And 30 seconds go by
    And the workout player reports the workout "halted"
    And 20 seconds go by
    Then the workout HUD shows the time left "3:30"
    And the workout HUD shows the note "Workout halted · pedal to go on"
    And the workout note has an even frame in the zone colour
    When the workout player reports the workout "countdown 5 waiting"
    Then the workout HUD shows the note "Pedal faster · from 55 rpm"
    When the workout player reports the workout "countdown 3"
    Then the workout HUD shows the note "Going on in 3"
    And the workout note has an even frame in the zone colour
    When the workout player reports the workout "running"
    And 10 seconds go by
    Then the workout HUD shows the time left "3:20"
    And the workout HUD shows the note "Stay seated, spin it out"
