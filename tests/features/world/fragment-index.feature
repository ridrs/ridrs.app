@phase-10
Feature: A fragmented video opens at any second without reading up to it
  A video downloaded from YouTube is a fragmented MP4: its samples lie in fragments one after the
  other, and no table says where each begins. To show a second deep into it, the reader had to
  read every fragment before it, on a share some gigabytes. The video world reads the headers of
  the fragments once, keeps their times and places as the video's fragment index between rides,
  and opens the video by it: the fragment at the second shown is read, not those before it
  (ADR 0161). The first opening does not wait for it: it is read once the first picture was
  looked up, for the next opening. A route along such videos starts with its video, not with the
  road.

  A video streamed from YouTube (ADR 0178) carries its own table at its start: a segment index
  (`sidx`) with each fragment's time and size. Its fragment index comes from that table, with one
  read, and the video opens at any second the first time.

  The 20 s test pattern comes in 20 fragments of a second each. Its fragments are padded to the
  size of real ones, megabytes far apart: a reader that is asked for bytes close to those it reads
  reads on to them.

  Scenario: The first opening reads the fragment index and keeps it
    Given the 20 s test pattern as long-test-pattern-fragmented.mp4, each fragment padded to 256 kB
    And no fragment index is kept for the video
    When the video world opens the video
    Then the frame at 15.2 s is decoded from the keyframe at 15 s on
    And eventually the video world keeps a fragment index of 20 fragments for the video
    And reading the fragment index read none of the media data

  Scenario: A later opening reads only the fragment at the second shown
    Given the 20 s test pattern as long-test-pattern-fragmented.mp4, each fragment padded to 256 kB
    And the fragment index of the video is kept
    When the video world opens the video
    And the video world shows the frame at 15.2 s
    Then the video world showed the frame at 15.2 s
    And the video world read none of the fragments between the first and the one at 15 s

  Scenario: A fragment index that cannot be kept leaves the video as it was
    Given the 20 s test pattern as long-test-pattern-fragmented.mp4, each fragment padded to 256 kB
    And no fragment index can be kept
    When the video world opens the video
    Then the frame at 15.2 s is decoded from the keyframe at 15 s on

  Scenario: A video with a segment index opens at any second the first time
    Given the 20 s test pattern as long-test-pattern-dash.mp4, each fragment padded to 256 kB
    And no fragment index is kept for the video
    When the video world opens the video
    And the video world shows the frame at 15.2 s
    Then the video world showed the frame at 15.2 s
    And the video world read none of the fragments between the first and the one at 15 s

  Scenario: The fragment index of a video with a segment index is read from its start
    Given the 20 s test pattern as long-test-pattern-dash.mp4, each fragment padded to 256 kB
    And no fragment index is kept for the video
    When the fragment index of the video is read
    Then the video world keeps a fragment index of 20 fragments for the video
    And reading the fragment index read nothing past the first fragment's start
