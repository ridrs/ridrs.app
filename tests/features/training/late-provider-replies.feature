@training @ride-save
Feature: Account changes retire outstanding work
  Scenario: A calendar read from the previous intervals.icu account cannot overwrite the next one
    Given the ridrs plugins "planner-intervals-icu" together with the simulated intervals.icu
    And intervals.icu knows the athlete "Old Rider" with an FTP of 250 W and a weight of 72 kg
    And the secret store holds a token for intervals.icu
    And "intervals.icu" holds the next "calendar" reply
    And the host has started
    When I disconnect "intervals.icu" while the reply is pending
    And intervals.icu knows the athlete "New Rider" with an FTP of 210 W and a weight of 67 kg
    And I start connecting "intervals.icu" again
    And the athlete approves the sign-in
    Then "intervals.icu" shows the new rider even after the old reply arrives

  Scenario Outline: A late upload response cannot belong to another account
    Given the ridrs plugins "<plugin>" together with the simulated <provider>
    And the secret store holds <token>
    And "<service>" holds the next "upload" reply
    And the host has started
    When I upload a test file to "<service>"
    And I disconnect "<service>" while the reply is pending
    And I start connecting "<service>" again
    And the athlete approves the <signIn>
    Then "<service>" ignores the old upload reply

    Examples:
      | plugin                | provider      | token                     | service       | signIn         |
      | planner-intervals-icu | intervals.icu | a token for intervals.icu | intervals.icu | sign-in        |
      | planner-strava        | Strava        | valid Strava tokens       | strava        | Strava sign-in |

  Scenario Outline: Disconnect during code exchange prevents a late sign-in from restoring credentials
    Given the ridrs plugins "<plugin>" together with the simulated <provider>
    And "<service>" holds the next "sign-in" reply
    And the host has started
    When I start connecting "<service>" again
    And the athlete approves the <signIn>
    And I disconnect "<service>" while the reply is pending
    Then "<service>" stays disconnected when the sign-in reply arrives
    And the secret store holds no <credentials>

    Examples:
      | plugin                | provider      | service       | signIn         | credentials         |
      | planner-intervals-icu | intervals.icu | intervals.icu | sign-in        | intervals.icu token |
      | planner-strava        | Strava        | strava        | Strava sign-in | Strava tokens       |
