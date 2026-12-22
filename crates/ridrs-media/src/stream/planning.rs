// SPDX-License-Identifier: AGPL-3.0-or-later

//! Read demand takes priority over speculative windows. Live IDs own write permission.

use super::{Failure, Fetch, Inner, Stream};
use rangemap::RangeSet;
use std::{ops::Range, sync::Arc, time::Instant};

impl Inner {
    pub(super) fn live(&self, id: u64) -> bool {
        !self.closed && self.failed.is_none() && self.fetches.iter().any(|f| f.id == id)
    }

    fn cancel_where(&mut self, cancel: impl Fn(&Fetch) -> bool) {
        self.fetches.retain(|fetch| {
            if !cancel(fetch) {
                return true;
            }
            if let Some(abort) = &fetch.abort {
                abort.abort();
            }
            false
        });
        if self.fetches.is_empty() {
            self.rate.idle();
        }
    }

    pub(super) fn abort_all(&mut self) {
        self.cancel_where(|_| true);
    }

    pub(super) fn abandon(&mut self, mine: Vec<Failure>) {
        // Only this read and the fetch itself still hold the result.
        self.cancel_where(|fetch| {
            Arc::strong_count(&fetch.failure) == 2
                && mine.iter().any(|f| Arc::ptr_eq(f, &fetch.failure))
        });
    }

    /// What the cache holds or is being fetched.
    pub(super) fn covered(&self) -> RangeSet<u64> {
        let mut covered = self.have.clone();
        for fetch in &self.fetches {
            covered.insert(fetch.range.clone());
        }
        covered
    }

    /// Extend a short read to the minimum fetch size without overlapping another request.
    pub(super) fn next_range(&self, wanted: Range<u64>, minimum: u64) -> Option<Range<u64>> {
        if self.refused() {
            return None;
        }
        let covered = self.covered();
        let gap = covered.gaps(&wanted).next()?;
        let free = covered.gaps(&(gap.start..self.source.size)).next()?;
        let until = gap.end.max(gap.start.saturating_add(minimum)).min(free.end);
        Some(gap.start..until)
    }

    pub(super) fn remove_fetch(&mut self, id: u64) {
        self.fetches.retain(|f| f.id != id);
        if self.fetches.is_empty() {
            self.rate.idle();
        }
    }
}

impl Stream {
    /// Reads `window` ahead; chunks ahead outside it stop, keeping what they brought.
    pub(super) fn set_window(self: &Arc<Self>, inner: &mut Inner, window: Range<u64>) {
        self.cancel_outside(inner, &window);
        inner.window = Some(window);
        self.pump(inner);
    }

    pub(super) fn cancel_outside(&self, inner: &mut Inner, window: &Range<u64>) {
        inner.cancel_where(|f| {
            !f.waited() && (f.range.end <= window.start || f.range.start >= window.end)
        });
    }

    /// Starts chunks of the window ahead, `parallel` at a time, while no read waits for a fetch.
    pub(super) fn pump(self: &Arc<Self>, inner: &mut Inner) {
        if inner.waiting > 0
            || inner.closed
            || inner.failed.is_some()
            || inner.refused()
            || inner.fetches.iter().any(Fetch::waited)
        {
            return;
        }
        let Some(window) = inner.window.clone() else {
            return;
        };
        while inner.fetches.len() < self.settings.parallel {
            let Some(gap) = inner.covered().gaps(&window).next() else {
                break;
            };
            let chunk = gap.start..gap.start.saturating_add(self.settings.chunk).min(gap.end);
            self.start_fetch(inner, chunk);
        }
    }

    pub(super) fn start_fetch(self: &Arc<Self>, inner: &mut Inner, range: Range<u64>) -> Failure {
        let id = inner.next_id;
        inner.next_id += 1;
        if inner.fetches.is_empty() {
            inner.rate.busy_since = Some(Instant::now());
        }
        let failure = Failure::default();
        let task = self.runtime.spawn(self.clone().fetch(id, range.clone()));
        inner.fetches.push(Fetch {
            id,
            range,
            failure: failure.clone(),
            abort: Some(task.abort_handle()),
        });
        failure
    }
}
