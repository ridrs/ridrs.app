@devices @ui
Feature: The device setup, opened from the device status at the top
  The device status among the global actions opens the device setup: one row per kind of
  device, with its state. The trainer measures power too and is the only source of power so far,
  so the power row shows the trainer, the same way as in its own row. Close (or Done, once
  everything is connected) leads back to the main screen. The main screen has no devices tile.

  Background:
    Given the ridrs plugins "activity-session, ui-main-screen, ui-tile-ride-start, ui-activity-screen, ui-devices" together with a test device plugin "test-device"
    And the host has started
    And the ridrs UI is shown

  Scenario: The device status opens the device setup
    When I open the device setup from the main screen
    Then the "setup" screen is shown

  Scenario: The device setup shows one row per kind
    Given "test-device" reported its "trainer" "KICKR CORE 1234" as "connected"
    And "test-device" reported its "heart-rate" "HRM-Pro 42" as "reconnecting"
    When I open the device setup from the main screen
    Then the device setup shows:
      | device             | detail                      | status        |
      | Power Meter        | KICKR CORE 1234             | Connected     |
      | Smart Trainer      | KICKR CORE 1234             | Connected     |
      | Heart Rate Monitor | HRM-Pro 42                  | Reconnecting… |

  Scenario: The power row follows the trainer
    Given "test-device" reported its "trainer" "KICKR CORE 1234" as "reconnecting"
    When I open the device setup from the main screen
    Then the device setup shows:
      | device             | detail                          | status        |
      | Power Meter        | KICKR CORE 1234                 | Reconnecting… |
      | Smart Trainer      | KICKR CORE 1234                 | Reconnecting… |
      | Heart Rate Monitor | e.g. Polar, Garmin, Apple Watch | Not set up    |

  Scenario: Kinds without a device are not set up
    When I open the device setup from the main screen
    Then the device setup shows:
      | device             | detail                          | status     |
      | Power Meter        | e.g. Assioma, Favero, Stages    | Not set up |
      | Smart Trainer      | e.g. Wahoo, Tacx, Elite         | Not set up |
      | Heart Rate Monitor | e.g. Polar, Garmin, Apple Watch | Not set up |

  Scenario: The device setup follows the devices while it is open
    Given I open the device setup from the main screen
    When "test-device" reports its "trainer" "KICKR CORE 1234" as "connected"
    Then the device setup shows the "Smart Trainer" as "Connected"

  Scenario: Close leads back to the main screen
    Given I open the device setup from the main screen
    Then the device setup ends with the button "Close"
    When I press the button at the end of the device setup
    Then the "main" screen is shown

  Scenario: The main screen shows no devices tile and does not know the setup
    Then no contribution "ui-devices/devices" is mounted
    And the manifest and the client of "ui-main-screen" mention none of "ui-devices, setup"
