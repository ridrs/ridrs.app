// SPDX-License-Identifier: AGPL-3.0-or-later

//! A slow or reloaded page needs the most recent byte count, even if the worker has stalled.

use serde::Serialize;
use std::time::{Duration, Instant};
use tokio::sync::watch;

#[derive(Clone, Copy, PartialEq, Serialize)]
pub struct Progress {
    pub received: u64,
    pub size: Option<u64>,
}

const INTERVAL: Duration = Duration::from_millis(250);

pub fn throttled(mut send: impl FnMut(Progress)) -> impl FnMut(u64, Option<u64>) {
    let mut last = Instant::now() - INTERVAL;
    move |received, size| {
        if last.elapsed() >= INTERVAL || size == Some(received) {
            last = Instant::now();
            send(Progress { received, size });
        }
    }
}

#[derive(Clone)]
struct Snapshot<T> {
    progress: Option<Progress>,
    result: Option<Result<T, String>>,
}

pub struct Updates<T>(watch::Sender<Snapshot<T>>);
#[derive(Clone)]
pub struct Subscription<T>(watch::Receiver<Snapshot<T>>);

impl<T> Updates<T> {
    pub fn new() -> Self {
        Self(
            watch::channel(Snapshot {
                progress: None,
                result: None,
            })
            .0,
        )
    }

    pub fn subscribe(&self) -> Subscription<T> {
        Subscription(self.0.subscribe())
    }

    /// Retire the old page, including its right to import a completed download.
    pub fn take_over(&mut self) -> Subscription<T> {
        let progress = self.0.borrow().progress;
        self.0 = watch::channel(Snapshot {
            progress,
            result: None,
        })
        .0;
        self.subscribe()
    }

    pub fn report(&self, progress: Progress) {
        self.0
            .send_modify(|current| current.progress = Some(progress));
    }

    pub fn finish(self, result: Result<T, String>) {
        self.0.send_modify(|current| current.result = Some(result));
    }
}

impl<T: Clone> Subscription<T> {
    pub async fn wait(mut self, mut report: impl FnMut(Progress)) -> Result<T, String> {
        let mut last = None;
        loop {
            let current = self.0.borrow_and_update().clone();
            if current.progress != last {
                if let Some(progress) = current.progress {
                    report(progress);
                }
                last = current.progress;
            }
            if let Some(result) = current.result {
                return result;
            }
            self.0
                .changed()
                .await
                .map_err(|_| "Media listener disconnected")?;
        }
    }
}
