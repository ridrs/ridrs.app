@phase-10
Feature: A route's video is read far ahead of the rider, beside the render thread
  A route's video can lie on a network share that answers every request after a few
  milliseconds and now and then hangs for seconds. Read packet by packet, each with a request of
  its own, such a share cannot keep up with a fast rider, and the picture freezes. The video world
  therefore reads the file in large blocks and keeps a generous stretch of the video ahead of
  the rider in memory: about a minute, within a bound. A rider who keeps riding never waits for
  the share. The reading and demuxing run in a worker; the render thread only gets the samples.

  Background:
    Given the 20 s test pattern long-test-pattern.webm on a network share
    And the video is read ahead 8 s in blocks of 16 KB, keeping at most 512 KB

  Scenario: The video is read in large blocks, not packet by packet
    When the rider rides on from 0 s to 10 s of the video
    Then the share was asked fewer than 60 times
    And every read of the share started at a block boundary

  Scenario: The read-ahead reaches far beyond the rider
    When the rider rides on from 0 s to 2 s of the video
    And the share stops answering
    Then the video world can still show the frame at 9.5 s

  Scenario: A share that hangs for seconds does not hold the picture
    When the rider rides on from 0 s to 2 s of the video
    And the share stops answering
    And the rider rides on from 2 s to 8 s of the video
    Then the picture kept up with the rider from 2 s to 8 s

  Scenario: The read-ahead stays within its bound
    When the rider rides on from 0 s to 20 s of the video
    Then the read-ahead never held more than 512 KB

  Scenario: The render thread gets the samples and never reads the file
    When the video is opened in a worker
    And the rider rides on from 0 s to 3 s of the video
    Then the picture kept up with the rider from 0 s to 3 s
    And only the worker read the file

  Scenario: Reads that jump through the file, as an index lookup does, read only what they ask
    When the video world reads 20 bytes at 20 places 48 KB apart
    Then the share sent fewer than 1 KB

  Scenario: An index lookup that reads a box's header and then its body still reads only what it asks
    When the video world reads a 16-byte header and the 1 KB behind it at 20 places 48 KB apart
    Then the share sent fewer than 30 KB
