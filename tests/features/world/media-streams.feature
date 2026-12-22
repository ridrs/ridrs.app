Feature: A video is streamed from a URL instead of downloaded
  A route's video can be ridden without downloading it first: the media storage streams it from a
  URL that answers ranges, such as a YouTube video's (ADR 0178). Its media path then serves the
  video's bytes by range, as a downloaded file's would, and every player reads it as it reads a
  file. Such a URL stops working after some hours or when the source refuses it: the stream says
  that it needs a new one, and a read waits for it a while.

  The native app keeps what it fetched in a cache on the device and reads ahead; the Rust tests of
  `ridrs-media` cover that. The media storage of these scenarios streams without a cache. A
  simulated video host serves the 20 s test pattern in fragments, and takes one token in its URLs.

  Background:
    Given a simulated video host serving the fragmented test pattern with the token "a"

  Scenario: A wrong interval must not be passed to the video player
    Given the simulated video host answers with the first interval instead
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a"
    Then a read of bytes 1000 to 1999 at the media URL of "videos/y/Col.mp4" is answered with HTTP 502

  Scenario: A resumed download cannot overwrite a good video with the wrong interval
    Given the media storage holds a file "videos/y/Col.mp4" saying "previous video"
    And the simulated video host answers with the first interval instead
    When the media storage resumes "videos/y/Col.mp4" after 1000 bytes
    Then the download failed with a range error
    And the media URL of "videos/y/Col.mp4" serves "previous video"

  Scenario: A download interrupted after the last byte recovers from HTTP 416
    When the media storage resumes "videos/y/Col.mp4" after the last byte
    Then the downloaded "videos/y/Col.mp4" matches the fragmented test pattern
    And the last request to the simulated video host was for the whole file

  Scenario: A streamed video is read by range at its media URL
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a"
    Then bytes 1000 to 1999 at the media URL of "videos/y/Col.mp4" are those of the fragmented test pattern
    And the stream of "videos/y/Col.mp4" needs no new URL

  Scenario: The stream is read before a file at its path
    Given the media storage holds a file "videos/y/Col.mp4" saying "an old download"
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a"
    Then bytes 0 to 99 at the media URL of "videos/y/Col.mp4" are those of the fragmented test pattern
    When the stream of "videos/y/Col.mp4" is closed
    Then the media URL of "videos/y/Col.mp4" serves "an old download"

  Scenario: A refused URL holds the read until a new one comes
    Given the simulated video host takes only the token "b"
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a"
    And a read of bytes 0 to 99 at the media URL of "videos/y/Col.mp4" starts
    Then the stream of "videos/y/Col.mp4" needs a new URL because it was "refused"
    When the stream of "videos/y/Col.mp4" is renewed with the token "b"
    Then that read gets bytes 0 to 99 of the fragmented test pattern
    And the stream of "videos/y/Col.mp4" needs no new URL

  Scenario: A read without a new URL gives up after its time
    Given the simulated video host takes only the token "b"
    And the media storage waits 1 s for a new URL
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a"
    Then a read of bytes 0 to 99 at the media URL of "videos/y/Col.mp4" is answered with HTTP 504

  Scenario: A URL that expires soon asks for a new one
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a", expiring in 20 minutes
    Then the stream of "videos/y/Col.mp4" needs a new URL because it was "expiring"
    When the stream of "videos/y/Col.mp4" is renewed with the token "a"
    Then the stream of "videos/y/Col.mp4" needs no new URL

  Scenario: A URL that expires in hours needs nothing yet
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a", expiring in 360 minutes
    Then the stream of "videos/y/Col.mp4" needs no new URL

  Scenario: A new URL of another size ends the stream
    When the media storage streams "videos/y/Col.mp4" from the simulated video host with the token "a"
    And the stream of "videos/y/Col.mp4" is renewed with a URL of 1000 bytes
    Then the stream of "videos/y/Col.mp4" has failed
    And a read of bytes 0 to 99 at the media URL of "videos/y/Col.mp4" is answered with HTTP 502

  Scenario: The video world tells the stream to read five minutes of the video ahead
    Given a simulated video host serving long-test-pattern.webm with the token "a"
    When the video world plays 3 s of the video at the simulated video host's URL, read in blocks of 16 KB
    Then the video world's later reads asked to read about 300 s of the video ahead

  Scenario: The briefing reads the first playable seconds deep in the video
    Given a simulated video host serving long-test-pattern-dash.mp4 with the token "a"
    When the briefing prepares the stream from second 14
    Then the host served the samples around second 17

  Scenario: The briefing asks the video worker for a short warm-up without starting playback
    Given a simulated video host serving long-test-pattern-dash.mp4 with the token "a"
    When the briefing asks the video worker to prepare the stream from second 14
    Then the host served the samples around second 17
