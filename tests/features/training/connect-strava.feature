@training @ui
Feature: Connecting Strava and refreshing expiring tokens
  The rider connects their Strava account in Data & connections in the settings (ADR 0116, ADR 0140). ridrs opens Strava in the
  system browser, receives the authorization code (on 127.0.0.1 or via the relay's deep link), and
  exchanges it through the stateless relay proxy at https://ridrs.app/strava/oauth/token so no
  client secret ever exists in ridrs. Access and refresh tokens stay in the secret store alone;
  expired access tokens refresh automatically via /strava/oauth/refresh, and a revoked refresh token
  asks the rider to reconnect.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-area-me, ui-settings, planner-strava, ui-strava" together with the simulated Strava
    And Strava knows the athlete "Alex" "Rider" with an FTP of 250 W and a weight of 72 kg
    And the local time is "2026-11-04 08:00"

  Scenario: Connecting signs in via Strava and exchanges the code through the relay without a client secret
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I open Data & connections in the settings
    Then Data & connections shows "Strava · Not connected"
    And Data & connections offers a "Connect with Strava" button
    When I press "Connect with Strava"
    Then the Strava browser was opened at "https://www.strava.com/oauth/authorize" with:
      | response_type | code                                                                |
      | scope         | read,profile:read_all,profile:write,activity:read_all,activity:write |
      | redirect_uri  | http://127.0.0.1:53682/oauth/callback                               |
    And Data & connections shows "Connecting to Strava…"
    When the athlete approves the Strava sign-in
    Then the relay exchanged the Strava code without a client secret
    And the secret store holds the Strava tokens
    And Data & connections shows "Strava · Connected as Alex Rider"
    And Data & connections offers a "Disconnect Strava" button
    And no event, app state or app file contains any Strava token

  Scenario: Declining or tampering with the Strava sign-in keeps no token
    Given the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I open Data & connections in the settings
    And I press "Connect with Strava"
    And the athlete declines the Strava sign-in
    Then Data & connections shows "Sign-in cancelled"
    And the secret store holds no Strava tokens
    When I press "Connect with Strava"
    And the Strava browser returns a code with a different state
    Then Data & connections shows "Sign-in failed"
    And the secret store holds no Strava tokens

  Scenario: Deep-link sign-in bounces through the relay and reports the outcome
    Given the Strava system hands ridrs deep links to the app
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I open Data & connections in the settings
    And I press "Connect with Strava"
    Then the Strava browser was opened at "https://www.strava.com/oauth/authorize" with:
      | redirect_uri | https://ridrs.app/strava/oauth/callback |
    When the athlete approves the Strava sign-in
    Then the Strava sign-in came back as a deep link
    And Data & connections shows "Strava · Connected as Alex Rider"
    And the Strava relay was told the sign-in succeeded

  Scenario: An expired access token refreshes automatically without opening the browser
    Given the secret store holds an expired Strava access token with a valid refresh token
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I open Data & connections in the settings
    Then Data & connections shows "Strava · Connected as Alex Rider"
    And the relay refreshed the Strava token once
    And the Strava browser was not opened
    And no event, app state or app file contains any Strava token

  Scenario: A rejected refresh token forgets the tokens and asks to reconnect
    Given the secret store holds an expired Strava access token with a revoked refresh token
    When the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    And I open Data & connections in the settings
    Then Data & connections offers a "Reconnect Strava" button
    And the secret store holds no Strava tokens

  Scenario: Disconnecting revokes the token at Strava and forgets local data
    Given the secret store holds valid Strava tokens
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown
    When I open Data & connections in the settings
    And I press "Disconnect Strava"
    Then Strava received "POST /oauth/deauthorize"
    And the secret store holds no Strava tokens
    And Data & connections offers a "Connect with Strava" button
