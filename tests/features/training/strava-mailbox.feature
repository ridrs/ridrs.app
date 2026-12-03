@ui @training @mailbox
Feature: The relay's mailbox tells the app what changed on Strava
  Strava sends its webhook to the relay of ridrs, never to the app (ADR 0116). On connect the app
  registers this device at the relay for Strava, with two public keys and the access token, once.
  At start and after the connect the app fetches the sealed events, opens them and acknowledges
  them. A created, changed or deleted activity makes the rides of Strava stale: they are read again,
  though they were read minutes ago. A deauthorization on Strava's side forgets the tokens and what
  was read, as a disconnect does. A disconnect deletes the registration at the relay.

  Here Strava, the relay, the browser and the secret store are simulated. It is Wednesday 4
  November 2026.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings, ui-area-training, ui-area-me, profile-local, planner-strava, ui-strava, ui-training-plan, ui-next-ride" together with the simulated Strava
    And a test device plugin "test-device"
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And Strava has done:
      | date       | start | type | name       | duration |
      | 2026-11-02 | 07:30 | Ride | Sweet Spot | 1h       |
    And the local time is "2026-11-04 08:00"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I open Data & connections in the settings
    And I press "Connect with Strava"
    And the athlete approves the Strava sign-in
    Then Data & connections shows "Strava · Connected as Alex Rider"
    When I press Back
    And I press "Training"
    Then the calendar day "Monday" shows "Sweet Spot" as done

  Scenario: Connecting registers the device for Strava, with the token sent once and the keys kept secret
    Then the relay registered a device for Strava
    And the relay got the Strava access token once, in the registration
    And the secret store holds the keys and the device id of the Strava mailbox

  Scenario: A new activity is read at the next start, though the rides were read minutes ago
    When Strava has done:
      | date       | start | type | name        | duration |
      | 2026-11-03 | 18:00 | Ride | Evening Spin | 45m     |
    And Strava sends the webhook "STRAVA_ACTIVITY_CREATED" for "Evening Spin"
    And the simulated Strava forgets the requests so far
    And ridrs restarted
    And I reload the UI
    And I press "Training"
    Then the calendar day "Tuesday" shows "Evening Spin" as done
    And the calendar day "Monday" shows "Sweet Spot" as done
    And the Strava relay received 1 requests "POST /updates/ack"
    And the Strava relay holds 0 events

  Scenario: A deleted activity leaves the calendar at the next start
    When Strava no longer has "Sweet Spot"
    And Strava sends the webhook "STRAVA_ACTIVITY_DELETED" for "Sweet Spot"
    And ridrs restarted
    And I reload the UI
    And I press "Training"
    Then the calendar day "Monday" shows 0 done rides
    And the Strava relay holds 0 events

  Scenario: A deauthorization on Strava forgets the tokens and the rides
    When the athlete deauthorizes ridrs on Strava
    And ridrs restarted
    And I reload the UI
    And I open Data & connections in the settings
    Then Data & connections shows "Strava · Not connected"
    And the secret store holds no Strava tokens
    And no app file holds what was read from Strava
    And the relay forgot the Strava device
    When I press Back
    And I press "Training"
    Then the calendar day "Monday" shows 0 done rides

  Scenario: Disconnecting deletes the registration at the relay
    When I press Back
    And I open Data & connections in the settings
    And I press "Disconnect Strava"
    Then Data & connections shows "Strava · Not connected"
    And the relay forgot the Strava device
    And the secret store holds no keys and no device id of the Strava mailbox
