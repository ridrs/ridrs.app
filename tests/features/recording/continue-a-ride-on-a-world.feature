@phase-9 @fake-timers
Feature: A continued ride on a world keeps taking the landscape's terrain
  The driver "world-driver-ui" numbers the windows it accepts, so that the spatial layer sees them
  ascend across rides. Continuing an interrupted ride rebuilds it from its journal, which holds
  only the ride and its pre-roll, not the rides before it in the same run. The driver goes on
  after the highest window it saw, the recorded ones included: the landscape's next windows still
  ascend, the continued ride reads them, and the next ride starts once its world is ready.

  Background:
    Given the ridrs physics plugins, "recording-session" and "export-fit" together with a test device plugin "test-device", a probe plugin "test-ui" and the memory storage
    And the plugin "world-driver-ui" is loaded as well
    And the host has started
    And "test-ui" asks to start a ride on the landscape "test-world/landscape" along the route "test-route"
    And the UI observed revision 1 of the terrain from 0 m, 1 m apart, with the gradients "0, 0" %
    And the UI observed revision 2 of the terrain from 0 m, 1 m apart, with the gradients "0, 0" %
    And "test-device" delivered only power 200 W every 0.25 s for 5 seconds
    And "test-ui" published "activity.finish-requested" through the UI bridge
    And 70 s pass
    And "test-ui" asks to start a ride on the landscape "test-world/landscape" along the route "test-route"
    And the UI observed revision 1 of the terrain from 0 m, 1 m apart, with the gradients "0, 0" %
    And "test-device" delivered only power 200 W every 0.25 s for 30 seconds
    And the machine lost power
    And 60 s pass
    And ridrs started again
    And the rider continued the interrupted ride
    And "test-ui" published "activity.resume-requested" through the UI bridge

  Scenario: The continued ride reads the landscape's next window
    When the UI observes revision 2 of the terrain from 0 m, 100 m apart, with the gradients "5, 5, 5, 5, 5" %
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    Then the gradient at "+169.6 s" is 5 %
    And no "terrain-preview-rejected" diagnostic was reported

  Scenario: The next ride rolls once its world is ready
    Given "test-ui" published "activity.finish-requested" through the UI bridge
    And "test-ui" asks to start a ride on the landscape "test-world/landscape" along the route "test-route"
    When the UI observes revision 1 of the terrain from 0 m, 1 m apart, with the gradients "0, 0" %
    And "test-device" delivers only power 200 W every 0.25 s for 5 seconds
    Then the virtual speed at "+170 s" is greater than 0 km/h
