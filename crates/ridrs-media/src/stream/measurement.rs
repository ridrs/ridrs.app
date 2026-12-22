// SPDX-License-Identifier: AGPL-3.0-or-later

//! Throughput over active network time, excluding cache hits and idle intervals.

use super::{Need, Stream};
use std::time::{Duration, Instant};

#[derive(Default)]
pub(super) struct Rate {
    pub(super) arrived: u64,
    busy: Duration,
    pub(super) busy_since: Option<Instant>,
}

impl Rate {
    pub(super) fn idle(&mut self) {
        if let Some(since) = self.busy_since.take() {
            self.busy += since.elapsed();
        }
    }
    /// One rate per window of network activity. Idle time and cached reads never count.
    pub(super) fn measure(&mut self, window: Duration) -> Option<u64> {
        let since = self.busy_since?;
        let elapsed = self.busy + since.elapsed();
        if elapsed < window {
            return None;
        }
        let bytes = std::mem::take(&mut self.arrived);
        self.busy = Duration::ZERO;
        self.busy_since = Some(Instant::now());
        Some((bytes as f64 / elapsed.as_secs_f64()) as u64)
    }
}

impl Stream {
    pub(super) fn check_throttle(&self, id: u64) {
        let mut inner = self.inner.lock().unwrap();
        if !inner.live(id) {
            return;
        }
        let Some(rate) = inner.rate.measure(self.settings.throttle_window) else {
            return;
        };
        if inner.needs_url.is_some() && inner.needs_url != Some(Need::Throttled) {
            return;
        }
        inner.needs_url = inner
            .source
            .min_rate
            .filter(|min| rate < *min)
            .map(|_| Need::Throttled);
        let mut state = inner.state();
        state.bytes_per_second = Some(rate);
        drop(inner);
        (self.on_change)(&state);
    }
}
