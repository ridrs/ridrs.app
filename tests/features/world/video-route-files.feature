Feature: The video world says why a route's video is missing
  The video world plays the files of the route's offer once it is ready (ADR 0068). Where the
  offer is not ready, the world says why, in the rider's words: a route that failed gives the
  reason of its downloader, such as a stream that YouTube sends too slowly (ADR 0178), and never
  that the route "is not downloaded". A streamed route that fails during the ride says the same.

  Scenario: A route on the device gives its files
    Given the offer of the ridden route is ready with the files "route.xml, video.mp4"
    Then the video world loads the files "route.xml, video.mp4"

  Scenario: A route that failed says its downloader's reason
    Given the offer of the ridden route failed with "The stream failed: no byte for 5s"
    Then the video world says "The video cannot be shown: The stream failed: no byte for 5s"

  Scenario: A route not on the device says so
    Given the offer of the ridden route is fetchable
    Then the video world says "The video cannot be shown: the route is not on this device"

  Scenario: A route still coming to the device says so
    Given the offer of the ridden route is fetching
    Then the video world says "The video cannot be shown: the route is still coming to this device"

  Scenario: The reasons are said in German too
    Given the offer of the ridden route is fetchable
    Then in German the video world says "Das Video kann nicht gezeigt werden: Die Route ist nicht auf diesem Gerät"
