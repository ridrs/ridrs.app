@devices @fake-timers
Feature: ridrs remembers the devices of each kind across restarts
  The ten devices that connected last are remembered per kind in the machine's settings, the one
  used last first (ADR 0054, ADR 0117). While no device of the kind is held, the one used last
  that is in reach connects on its own: the device used last at once, one used before it once no
  device used later showed up for five seconds. With none of them in reach, ridrs connects as on
  its very first start: the best device found of the kind. A device held is never swapped on its
  own: one lost is tried again. A forgotten device leaves the list, and ridrs remembers that it was
  forgotten: no device of the kind connects on its own until the device setup opens.

  Background:
    Given a simulated BLE environment with a heart-rate sensor "HRM-Pro 42"
    And the simulated BLE environment also contains a heart-rate sensor "Polar H10 A1B2"
    And the ridrs plugins "device-heart-rate" running with the simulated BLE central

  Scenario: The device the rider connected connects again after a restart
    Given the device setup looks for devices
    And the rider connects the "heart-rate" "Polar H10 A1B2"
    And the heart-rate sensor "Polar H10 A1B2" is connected
    When ridrs restarts
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the heart-rate sensor "HRM-Pro 42" is not connected
    And the device status is:
      | kind       | state     | device         |
      | heart-rate | connected | Polar H10 A1B2 |

  Scenario: The first device found is remembered once it connected
    Given the heart-rate sensor "HRM-Pro 42" is connected
    When ridrs restarts
    Then the heart-rate sensor "HRM-Pro 42" is connected
    And the heart-rate sensor "Polar H10 A1B2" is not connected

  Scenario: While the device used last is away, the one used before it connects
    Given the heart-rate sensor "HRM-Pro 42" is connected
    And the device setup looks for devices
    And the rider connects the "heart-rate" "Polar H10 A1B2"
    And the heart-rate sensor "Polar H10 A1B2" is connected
    And the heart-rate sensor "Polar H10 A1B2" is switched off
    When ridrs restarts
    And 5 seconds pass
    Then the heart-rate sensor "HRM-Pro 42" is connected
    When the heart-rate sensor "Polar H10 A1B2" is switched on
    And 60 seconds pass
    Then the heart-rate sensor "HRM-Pro 42" is connected
    And the heart-rate sensor "Polar H10 A1B2" is not connected

  Scenario: The device used last connects, though one used before it was found first
    Given the machine settings of "device-heart-rate" remember the devices:
      | device         |
      | Polar H10 A1B2 |
      | HRM-Pro 42     |
    And the heart-rate sensor "Polar H10 A1B2" is switched off
    When ridrs restarts
    And 2 seconds pass
    And the heart-rate sensor "Polar H10 A1B2" is switched on
    And 1 second passes
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the heart-rate sensor "HRM-Pro 42" is not connected

  Scenario: With no device used before in reach, the strongest device found connects
    Given the machine settings of "device-heart-rate" remember the devices:
      | device          |
      | Garmin HRM-Dual |
    And the heart-rate sensor "HRM-Pro 42" has a signal of -80 dBm
    And the heart-rate sensor "Polar H10 A1B2" has a signal of -50 dBm
    When ridrs restarts
    And 5 seconds pass
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the heart-rate sensor "HRM-Pro 42" is not connected
    And the machine settings of "device-heart-rate" now remember the devices:
      | device          |
      | Polar H10 A1B2  |
      | Garmin HRM-Dual |

  Scenario: ridrs remembers the ten devices used last
    Given the machine settings of "device-heart-rate" remember the devices:
      | device    |
      | Old HR 1  |
      | Old HR 2  |
      | Old HR 3  |
      | Old HR 4  |
      | Old HR 5  |
      | Old HR 6  |
      | Old HR 7  |
      | Old HR 8  |
      | Old HR 9  |
      | Old HR 10 |
    And the heart-rate sensor "Polar H10 A1B2" is switched off
    When ridrs restarts
    And 5 seconds pass
    Then the heart-rate sensor "HRM-Pro 42" is connected
    And the machine settings of "device-heart-rate" now remember the devices:
      | device     |
      | HRM-Pro 42 |
      | Old HR 1   |
      | Old HR 2   |
      | Old HR 3   |
      | Old HR 4   |
      | Old HR 5   |
      | Old HR 6   |
      | Old HR 7   |
      | Old HR 8   |
      | Old HR 9   |

  Scenario: The device status names the three devices used last besides the current one
    Given the machine settings of "device-heart-rate" remember the devices:
      | device          |
      | Polar H10 A1B2  |
      | Garmin HRM-Dual |
      | Wahoo TICKR     |
      | Old HR 4        |
      | HRM-Pro 42      |
    When ridrs restarts
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the device status names the "heart-rate" devices used before:
      | device          | in reach |
      | Garmin HRM-Dual | no       |
      | Wahoo TICKR     | no       |
      | Old HR 4        | no       |

  Scenario: A device used before that is in reach is named with its id
    Given the machine settings of "device-heart-rate" remember the devices:
      | device         |
      | Polar H10 A1B2 |
      | HRM-Pro 42     |
    When ridrs restarts
    And the device setup looks for devices
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the device status names the "heart-rate" devices used before:
      | device     | in reach |
      | HRM-Pro 42 | yes      |

  Scenario: A forgotten device leaves the devices used before
    Given the machine settings of "device-heart-rate" remember the devices:
      | device         |
      | Polar H10 A1B2 |
      | HRM-Pro 42     |
    And ridrs restarted
    And the heart-rate sensor "Polar H10 A1B2" is connected
    When the rider forgot the "heart-rate"
    Then the machine settings of "device-heart-rate" now remember the devices:
      | device     |
      | HRM-Pro 42 |

  Scenario: The rider connects another device instead of the remembered one
    Given the heart-rate sensor "HRM-Pro 42" is connected
    And ridrs restarted
    When the device setup looks for devices
    And the rider connects the "heart-rate" "Polar H10 A1B2"
    And ridrs restarts
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the heart-rate sensor "HRM-Pro 42" is not connected

  Scenario: A forgotten device stays forgotten after a restart
    Given the device setup looks for devices
    And the rider forgot the "heart-rate"
    When ridrs restarts
    And 60 seconds pass
    Then the heart-rate sensor "HRM-Pro 42" is not connected
    And the heart-rate sensor "Polar H10 A1B2" is not connected
    And the device status is:
      | kind       | state        | device |
      | heart-rate | disconnected |        |
    When the device setup looks for devices
    Then the heart-rate sensor "HRM-Pro 42" is connected

  Scenario: The device remembered by an older ridrs connects again
    Given the machine settings of "device-heart-rate" hold the device "Polar H10 A1B2" of version 1
    When ridrs restarts
    Then the heart-rate sensor "Polar H10 A1B2" is connected
    And the heart-rate sensor "HRM-Pro 42" is not connected

  Scenario: Unreadable settings are reported and ridrs connects the first device found
    Given the machine settings of "device-heart-rate" hold "{not json"
    When ridrs restarts
    Then the heart-rate sensor "HRM-Pro 42" is connected
    And the host reported a "settings-invalid" problem for plugin "device-heart-rate"
