@ui
Feature: Maximizing the route map in the activity window
  During a ride, pressing M (either case, with no modifier and outside text fields) or clicking the
  mini-map in the route box opens a large north-up overview map over the HUD (`ADR 0179`). Pressing
  M again, pressing Back, or clicking the map's close button returns to the mini-map. The big map
  draws the ride's route, the part ridden and the rider, together with every other downloaded video
  route on the device. Clicking on the ride's route teleports the ride to that place
  (`activity.teleport-requested`), preferring the ride's route where another video shares the road;
  clicking on another video switches the ride onto that video at the clicked place
  (`activity.world-requested` with `entry`). The big map stays open after a teleport.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-activity-screen, ui-hud-gauges, ui-debriefing" together with a test device plugin "test-device"
    And the route box fixture route is installed
    And the host has started
    And the ridrs UI is shown

  Scenario: M maximizes the route map and M again returns to the mini-map
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When I press the key "m"
    Then the big route map is shown
    When I press the key "M"
    Then the big route map is not shown
    And the route box sits at the top right

  Scenario: Clicking the mini-map opens the big map, and Back or the close button closes it
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When the rider clicks the mini route map
    Then the big route map is shown
    When I press Back
    Then the big route map is not shown
    When I press the key "m"
    And the rider clicks the big map's close button
    Then the big route map is not shown

  Scenario: The big map is north-up and draws the ride's route, the rider, and all other downloaded videos
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    And the world reports the rider at 46.0040, 7.0000 after 450 m
    When I press the key "m"
    Then the big route map is not tilted
    And the big route map shows the title "Hill"
    And the big route map marks the rider
    And the big route map draws the other video routes "fixture-route-box/branch, fixture-route-box/cut, fixture-route-box/flat, fixture-route-box/out-and-back, fixture-route-box/pass"

  Scenario: A click on the ride's route on the big map teleports there, preferring the ride's route on shared roads
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When I press the key "m"
    And the rider clicks the big map at 46.0020, 7.0000
    Then the route box asked to teleport the ride to 222 m
    And the big route map is shown

  Scenario: After a cut of the video a click on the big map teleports the odometer, not the track
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "cut"
    And the world reports the rider at 46.0220, 7.0000 after 667 m
    And the physics reports a road gradient of 2.0 % after 667 m
    When I press the key "m"
    And the rider clicks the big map at 46.0240, 7.0000
    Then the route box asked to teleport the ride to 889 m
    And the big route map is shown

  Scenario: A click on another video on the big map switches the ride onto that video at that place
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When I press the key "m"
    And the rider clicks the big map at 46.0040, 6.9960
    Then the big route map asked to switch the ride to the route "branch" on "fixture-route-box/landscape" at 309 m
    And the big route map is shown

  Scenario: M does not toggle the map while a dialog is open over the ride
    Given "test-device" asks to start a ride on the landscape "fixture-route-box/landscape" along the route "hill"
    When I move the focus to "Menu"
    And I press Enter
    And I press the key "m"
    Then the big route map is not shown

