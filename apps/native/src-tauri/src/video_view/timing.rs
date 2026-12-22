// SPDX-License-Identifier: AGPL-3.0-or-later

use crate::window_frame::Frame;
use serde::Deserialize;

/// One stretch of the timetable: from the page time `from` (ms) on, the video time `time` (s) at `rate`.
#[derive(Debug, Deserialize, Clone, Copy, PartialEq)]
pub struct Segment {
    pub from: f64,
    pub time: f64,
    pub rate: f64,
}

/// The video time over page time up to `to` (ms), sent at `sent` (page ms).
#[derive(Debug, Deserialize, Clone)]
pub struct Timetable {
    pub sent: f64,
    pub segments: Vec<Segment>,
    pub to: f64,
    pub frame: Frame,
}

/// The difference between the host clock and the page clock (ms), estimated from when timetables
/// were sent and when they arrived: the smallest difference of the last seconds, the one the
/// message took least time for.
#[derive(Default)]
pub struct ClockOffset {
    seen: Vec<(f64, f64)>,
}

impl ClockOffset {
    /// How long the differences are kept (ms of host time).
    const KEPT_MS: f64 = 5000.0;

    pub fn arrived(&mut self, sent: f64, arrival: f64) {
        self.seen.retain(|(at, _)| arrival - at <= Self::KEPT_MS);
        self.seen.push((arrival, arrival - sent));
    }

    /// The host time (ms) of the page time `page`; none before the first timetable.
    pub fn host(&self, page: f64) -> Option<f64> {
        self.seen
            .iter()
            .map(|(_, difference)| *difference)
            .reduce(f64::min)
            .map(|offset| page + offset)
    }
}

/// The segment of `timetable` at the page time `page`, and whether the video holds there because
/// the timetable ends before it. Before the first segment, the first.
pub fn segment_at(timetable: &Timetable, page: f64) -> Option<(Segment, bool)> {
    let segment = timetable
        .segments
        .iter()
        .rev()
        .find(|segment| segment.from <= page)
        .or(timetable.segments.first())?;
    if page < timetable.to {
        return Some((*segment, false));
    }
    let last = timetable
        .segments
        .iter()
        .rev()
        .find(|segment| segment.from <= timetable.to)
        .unwrap_or(segment);
    Some((
        Segment {
            from: timetable.to,
            time: last.time + last.rate * (timetable.to - last.from) / 1000.0,
            rate: 0.0,
        },
        true,
    ))
}
