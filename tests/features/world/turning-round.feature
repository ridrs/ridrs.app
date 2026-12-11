@phase-10
Feature: A rider turns round onto a video of the same road the other way
  Where another video route on the device runs the road the rider is on the other way (ADR 0170),
  the video world offers to turn round onto it (here every other route is 10 km long): R does it, and so does the button that says so,
  reached with the arrows and Enter like the ride's other buttons. The ride turns onto that route,
  joined where the rider is. Of several, the one with the most of it left is offered; one whose
  video is not ready to be joined in the middle is not.

  Background:
    Given the video route runs the road of "Col de Menée" the other way from 1000 m to 5000 m, where it is joined at 9000 m to 5000 m

  Scenario: On the shared road the rider can turn round
    When the rider is at 3000 m
    Then the rider can turn round onto "Col de Menée", joined at 7000 m

  Scenario: Off the shared road the rider cannot turn round
    When the rider is at 500 m
    Then the rider cannot turn round

  Scenario: A video not ready to be joined in the middle is not offered
    Given the video of "Col de Menée" is not ready to be joined where the rider turns round
    When the rider is at 3000 m
    Then the rider cannot turn round

  Scenario: Of two routes the other way, the one with more left is offered
    Given the video route runs the road of "Valdrome" the other way from 1000 m to 5000 m, where it is joined at 4500 m to 500 m
    When the rider is at 3000 m
    Then the rider can turn round onto "Valdrome", joined at 2500 m

  Scenario Outline: R turns round, but not with a modifier or typed into a field
    When the rider presses "<keys>"
    Then the key <does> turn round

    Examples:
      | keys  | does     |
      | r     | does     |
      | R     | does     |
      | Cmd+R | does not |
      | Alt+R | does not |
      | g     | does not |

  Scenario: R typed into a text field does not turn round
    When the rider presses "r" in a text field
    Then the key does not turn round
