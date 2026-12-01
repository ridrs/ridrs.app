@ui
Feature: The rider chooses who shifts the virtual gears
  The settings offer the choice between ridrs shifting over FTMS (the default) and the trainer
  shifting itself over the Zwift protocol (ADR 0134). The choice takes effect at once, is kept
  when ridrs restarts, and reaches the trainer's device plugin as an input of the ride. The
  settings say plainly what really happens when the trainer cannot do it.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-main-menu, ui-main-top-bar, ui-settings" together with a test device plugin "test-device"
    And the host has started
    And the main screen is 1400 px wide
    And the ridrs UI is shown

  Scenario: ridrs shifts by default
    When I press "Settings"
    Then the button "ridrs (FTMS)" is on
    And the shifting status reads "ridrs shifts the gears and sends the trainer the load over FTMS."
    And the latest "trainer.shifting-chosen" event has the mode "app"

  Scenario: The rider chooses the trainer, and the device plugin hears it
    When I press "Settings"
    And I press "Trainer (Zwift)"
    Then the button "Trainer (Zwift)" is on
    And the shifting status reads "The trainer shifts the gears itself, as soon as a trainer is connected."
    And the latest "trainer.shifting-chosen" event has the mode "trainer"

  Scenario: The choice is kept when ridrs restarts
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And ridrs restarted
    And I reload the UI
    And I press "Settings"
    Then the button "Trainer (Zwift)" is on
    And the user settings hold the file "config/user/ui-settings/trainer-shifting.json"

  Scenario: A trainer without the Zwift service is said to leave ridrs shifting
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reported the control "granted" of its trainer in the mode "simulation" with the shifting chosen "trainer", active "app" and Zwift "not-offered"
    Then the shifting status reads "This trainer does not offer Zwift shifting: ridrs shifts the gears over FTMS instead."

  Scenario: A bicycle with gears beyond Zwift's range is said to leave ridrs shifting
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reported the control "granted" of its trainer in the mode "simulation" with the shifting chosen "trainer", active "app" and Zwift "gears-out-of-range"
    Then the shifting status reads "Your bicycle has gears beyond Zwift’s range (0.75 to 5.49): ridrs shifts the gears over FTMS instead."

  Scenario: A trainer that shifts itself is said so
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reported the control "granted" of its trainer in the mode "zwift-simulation" with the shifting chosen "trainer", active "trainer" and Zwift "ready"
    Then the shifting status reads "The trainer shifts the gears itself (Zwift protocol); its speed is the ride speed."

  Scenario: In German
    When I press "Settings"
    And I press "Deutsch"
    And I press "Trainer (Zwift)"
    Then the shifting status reads "Der Trainer schaltet die Gänge selbst, sobald ein Trainer verbunden ist."

  Scenario: The virtual freewheel is not offered with ridrs shifting, and is off by default with the trainer shifting
    When I press "Settings"
    Then the freewheel status reads "Virtual freewheel: Only with the trainer shifting itself (Zwift)."
    And the latest "trainer.freewheel-chosen" event has the enabled "false"
    When I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    Then the button "Virtual freewheel: Off" is on
    And the freewheel status reads "The rider’s power drives the virtual bike at all times, as before."
    And the latest "trainer.freewheel-chosen" event has the enabled "false"

  Scenario: Switching the virtual freewheel on reaches the ride and is kept
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Virtual freewheel: On"
    Then the button "Virtual freewheel: On" is on
    And the latest "trainer.freewheel-chosen" event has the enabled "true"
    When ridrs restarted
    And I reload the UI
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Settings"
    Then the button "Virtual freewheel: On" is on
    And the user settings hold the file "config/user/ui-settings/trainer-freewheel.json"

  Scenario: A stored "on" has no effect with ridrs shifting and comes back with the trainer shifting
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Virtual freewheel: On"
    And I press "ridrs (FTMS)"
    And "test-device" reports that ridrs shifts the virtual gears
    Then the freewheel status reads "Virtual freewheel: Only with the trainer shifting itself (Zwift)."
    And the latest "trainer.freewheel-chosen" event has the enabled "false"
    When I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    Then the button "Virtual freewheel: On" is on
    And the latest "trainer.freewheel-chosen" event has the enabled "true"

  Scenario: The inertia compensation is offered once the trainer shifting is chosen, off by default, and says what it does when on
    When I press "Settings"
    Then the compensation status reads "Inertia compensation: Only with the trainer shifting itself and the virtual freewheel on."
    And the latest "trainer.compensation-chosen" event has the enabled "false"
    When I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    Then the button "Inertia compensation: Off" is on
    When I press "Virtual freewheel: On"
    And I press "Inertia compensation: On"
    Then the button "Inertia compensation: On" is on
    And the compensation status reads "Going downhill, while you speed up, ridrs adds the resistance the missing inertia of the trainer would have given, so that pedalling hard in a hard gear does not run away. Only with the trainer shifting itself and the virtual freewheel on. Experimental, and the model does not show that it helps; try it only if your trainer does not emulate inertia."
    And the latest "trainer.compensation-chosen" event has the enabled "true"

  Scenario: The rider switches both options on before a trainer is connected, and they take effect once it shifts itself
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And I press "Virtual freewheel: On"
    Then the button "Virtual freewheel: On" is on
    And the freewheel status reads "On. It takes effect as soon as the trainer shifts the gears itself."
    And the latest "trainer.freewheel-chosen" event has the enabled "true"
    When I press "Inertia compensation: On"
    Then the button "Inertia compensation: On" is on
    And the compensation status reads "On. It takes effect as soon as the trainer shifts the gears itself."
    And the latest "trainer.compensation-chosen" event has the enabled "true"
    When "test-device" reports that the trainer shifts the virtual gears itself
    Then the freewheel status reads "Coasting is real: while the pedals are slower than the virtual bike, your power does not drive it and the trainer gets its lightest load; when they catch up, the load comes back. Provisional: modelled, not yet tested on a trainer."

  Scenario: The inertia compensation switched on without the freewheel says that it waits for the freewheel
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Inertia compensation: On"
    Then the button "Inertia compensation: On" is on
    And the compensation status reads "On, but it takes effect only with the virtual freewheel on."

  Scenario: The two options in German
    When I press "Settings"
    And I press "Deutsch"
    And I press "Trainer (Zwift)"
    And I press "Virtueller Freilauf: An"
    And I press "Trägheitsausgleich: An"
    Then the freewheel status reads "An. Wirkt, sobald der Trainer die Gänge selbst schaltet."
    When I press "Virtueller Freilauf: Aus"
    Then the compensation status reads "An, wirkt aber nur mit eingeschaltetem virtuellem Freilauf."

  Scenario: The inertia compensation is kept when ridrs restarts
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Virtual freewheel: On"
    And I press "Inertia compensation: On"
    And ridrs restarted
    And I reload the UI
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Settings"
    Then the button "Inertia compensation: On" is on
    And the user settings hold the file "config/user/ui-settings/trainer-compensation.json"

  Scenario: The catch-up assist is not offered with ridrs shifting
    When I press "Settings"
    Then the catch-up status reads "Catch-up assist: Only with the trainer shifting itself (Zwift)."
    And the latest "trainer.catch-up-chosen" event has the enabled "false"

  Scenario: The rider switches the catch-up assist on before a trainer is connected, and it takes effect once the trainer shifts itself
    When I press "Settings"
    And I press "Trainer (Zwift)"
    Then the button "Catch-up assist: Off" is on
    And the catch-up status reads "After an upshift the pedals load the legs again only once they have caught up with the bike, as on the road."
    When I press "Catch-up assist: On"
    Then the button "Catch-up assist: On" is on
    And the catch-up status reads "On. It takes effect as soon as the trainer shifts the gears itself."
    And the latest "trainer.catch-up-chosen" event has the enabled "true"
    When "test-device" reports that the trainer shifts the virtual gears itself
    Then the catch-up status reads "After an upshift, while your pedals are slower than the bike, ridrs sends the trainer a little more incline, so that the bike slows sooner and the load comes back sooner. The bike gets a little slower than on the road. Experimental."

  Scenario: The catch-up assist with the virtual freewheel on says that it waits for the freewheel to be off
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And "test-device" reports that the trainer shifts the virtual gears itself
    And I press "Catch-up assist: On"
    And I press "Virtual freewheel: On"
    Then the catch-up status reads "On, but it takes effect only with the virtual freewheel off."

  Scenario: The catch-up assist is kept when ridrs restarts
    When I press "Settings"
    And I press "Trainer (Zwift)"
    And I press "Catch-up assist: On"
    And ridrs restarted
    And I reload the UI
    And I press "Settings"
    Then the button "Catch-up assist: On" is on
    And the user settings hold the file "config/user/ui-settings/trainer-catch-up.json"

  Scenario: The catch-up assist in German
    When I press "Settings"
    And I press "Deutsch"
    And I press "Trainer (Zwift)"
    And I press "Einkuppelhilfe: An"
    Then the catch-up status reads "An. Wirkt, sobald der Trainer die Gänge selbst schaltet."
    When I press "Virtueller Freilauf: An"
    Then the catch-up status reads "An, wirkt aber nur mit ausgeschaltetem virtuellem Freilauf."
