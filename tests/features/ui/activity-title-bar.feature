@ui
Feature: The ride's HUD keeps clear of the window's title bar
  The Mac app has no title bar of its own: the page runs up to the top edge and the window's
  close, minimize and zoom buttons sit over it (`titleBarStyle: "Overlay"`). The shell knows how
  high that title bar is and tells the screens as `--ridrs-title-bar`: its height in a window,
  0 px in fullscreen, where the window has no title bar, and 0 px where the window draws its own.

  During a ride the activity screen draws the title bar like the Mac's own: a flat, nearly
  transparent, slightly darker bar with a hairline below and no shadow. The panels at the top of
  the HUD (the workout player, the ride's facts and the route box) stand below it, at
  `--ridrs-hud-inset-top`. In fullscreen the bar has no height and the panels move up to the top
  edge. Other screens draw no such bar.

  A headless DOM has no layout engine, so the scenarios assert the declared heights and offsets;
  the look of the bar is part of the manual check of apps/native.

  Background:
    Given the ridrs plugins "activity-session, metric-power, metric-cadence, ui-main-screen, ui-tile-ride-start, ui-activity-screen, ui-hud-gauges, ui-widget-workout, profile-local" together with a test device plugin "test-device"
    And the athlete profile on this device holds an FTP of 250 W and an LTHR of 170 bpm
    And the route box fixture route is installed
    And the host has started

  Scenario: In a window the HUD panels stand below the title bar
    Given the ridrs UI is shown in a window whose title bar of 28 px lies over the page
    When a ride with the workout "VO2max 5×4" on the route "hill" starts for an athlete with an FTP of 250 W
    And the workout player reports step 1 of the workout
    Then the window's title bar is 28 px high
    And the activity screen draws a title bar as high as the window's title bar
    And the HUD panels at the top keep 16 px below the window's title bar
    And the upper HUD panel "widget-workout" stands at the top inset of the HUD
    And the upper HUD panel "ride-facts" stands at the top inset of the HUD
    And the upper HUD panel "route-box" stands at the top inset of the HUD

  Scenario: In fullscreen the HUD panels are aligned at the top edge
    Given the ridrs UI is shown in a window whose title bar of 28 px lies over the page
    And a ride with the workout "VO2max 5×4" on the route "hill" starts for an athlete with an FTP of 250 W
    When the window is in fullscreen
    Then the window's title bar is 0 px high
    When the window leaves fullscreen
    Then the window's title bar is 28 px high

  Scenario: A window that draws its own title bar has none over the page
    Given the ridrs UI is shown
    When a ride with the workout "VO2max 5×4" on the route "hill" starts for an athlete with an FTP of 250 W
    Then the window's title bar is 0 px high

  Scenario: Only the ride marks the title bar
    Given the ridrs UI is shown in a window whose title bar of 28 px lies over the page
    Then the "main" screen is shown
    And no screen draws a title bar
