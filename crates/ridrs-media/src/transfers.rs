// SPDX-License-Identifier: AGPL-3.0-or-later

//! One writer per media target across HTTP downloads and saves from the stream cache.
//! The worker owns the attempt. A page may take over its subscription, never its lifetime.

use crate::fetch::{self, Cancellation, Fetched};
use crate::paths;
use crate::place::Held;
use crate::progress::{throttled, Progress, Subscription, Updates};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Clone, PartialEq)]
pub struct Source {
    pub url: String,
    pub expected_etag: Option<String>,
}

#[derive(Serialize)]
pub struct Active {
    job: String,
    target: String,
}

struct Download {
    source: Source,
    listener: Option<String>,
    updates: Updates<Fetched>,
}

struct Entry {
    target: String,
    cancel: Arc<Cancellation>,
    download: Option<Download>,
}

#[derive(Default)]
struct Registry {
    running: HashMap<String, Entry>,
    exiting: bool,
}

#[derive(Default, Clone)]
pub struct Transfers(Arc<Mutex<Registry>>);

pub struct Attempt {
    transfers: Transfers,
    job: String,
    cancel: Arc<Cancellation>,
}

impl Transfers {
    /// Spawn on the command's Tokio runtime. Dropping the page's future only drops its receiver.
    pub fn download(
        &self,
        client: &reqwest::Client,
        job: String,
        target: String,
        source: Source,
        held: Held,
    ) -> Result<Subscription<Fetched>, String> {
        let path = paths::resolve(held.root(), &target)?;
        let (attempt, subscription) = self.start(job, target, source.clone())?;
        let client = client.clone();
        tokio::spawn(async move {
            let result = fetch::fetch(
                &client,
                &path,
                &source.url,
                source.expected_etag.as_deref(),
                attempt.cancellation(),
                throttled(|update| attempt.report(update)),
            )
            .await;
            drop(held);
            attempt.finish(result);
        });
        Ok(subscription)
    }

    fn start(
        &self,
        job: String,
        target: String,
        source: Source,
    ) -> Result<(Attempt, Subscription<Fetched>), String> {
        let updates = Updates::new();
        let subscription = updates.subscribe();
        let download = Download {
            source,
            listener: None,
            updates,
        };
        Ok((self.reserve(job, target, Some(download))?, subscription))
    }

    pub fn save(&self, job: String, target: String) -> Result<Attempt, String> {
        self.reserve(job, target, None)
    }

    fn reserve(
        &self,
        job: String,
        target: String,
        download: Option<Download>,
    ) -> Result<Attempt, String> {
        let mut registry = self.0.lock().map_err(|e| e.to_string())?;
        if registry.exiting {
            return Err("The app is exiting".into());
        }
        if registry.running.contains_key(&job) {
            return Err(format!("Transfer {job} is already running"));
        }
        if registry
            .running
            .values()
            .any(|entry| entry.target == target)
        {
            return Err(format!("A transfer is already writing {target}"));
        }
        let cancel = Arc::new(Cancellation::default());
        registry.running.insert(
            job.clone(),
            Entry {
                target,
                cancel: cancel.clone(),
                download,
            },
        );
        Ok(Attempt {
            transfers: self.clone(),
            job,
            cancel,
        })
    }

    pub fn active(&self) -> Result<Vec<Active>, String> {
        let registry = self.0.lock().map_err(|e| e.to_string())?;
        Ok(registry
            .running
            .iter()
            .filter(|(_, entry)| entry.download.is_some() && !entry.cancel.cancelled())
            .map(|(job, entry)| Active {
                job: job.clone(),
                target: entry.target.clone(),
            })
            .collect())
    }

    pub fn attach(
        &self,
        job: &str,
        target: &str,
        source: &Source,
        listener: String,
    ) -> Result<Subscription<Fetched>, String> {
        let mut registry = self.0.lock().map_err(|e| e.to_string())?;
        let download = registry
            .running
            .get_mut(job)
            .filter(|entry| entry.target == target && !entry.cancel.cancelled())
            .and_then(|entry| entry.download.as_mut())
            .filter(|download| &download.source == source)
            .ok_or("Download no longer active for this source")?;
        download.listener = Some(listener);
        Ok(download.updates.take_over())
    }

    pub fn cancel(&self, job: &str, listener: Option<&str>) -> Result<(), String> {
        let registry = self.0.lock().map_err(|e| e.to_string())?;
        if let Some(entry) = registry.running.get(job) {
            if entry.download.as_ref().and_then(|d| d.listener.as_deref()) == listener {
                entry.cancel.cancel();
            }
        }
        Ok(())
    }

    pub fn end_all(&self) {
        let mut registry = self.0.lock().unwrap_or_else(|e| e.into_inner());
        registry.exiting = true;
        for entry in registry.running.values() {
            entry.cancel.cancel();
        }
    }
}

impl Attempt {
    pub fn cancellation(&self) -> &Cancellation {
        &self.cancel
    }

    fn report(&self, progress: Progress) {
        let registry = self.transfers.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(download) = registry
            .running
            .get(&self.job)
            .filter(|entry| Arc::ptr_eq(&entry.cancel, &self.cancel))
            .and_then(|entry| entry.download.as_ref())
        {
            download.updates.report(progress);
        }
    }

    fn remove(&self) -> Option<Entry> {
        let mut registry = self.transfers.0.lock().unwrap_or_else(|e| e.into_inner());
        let entry = registry.running.get(&self.job)?;
        if Arc::ptr_eq(&entry.cancel, &self.cancel) {
            registry.running.remove(&self.job)
        } else {
            None
        }
    }

    fn finish(self, result: Result<Fetched, String>) {
        if let Some(download) = self.remove().and_then(|entry| entry.download) {
            download.updates.finish(result);
        }
    }
}

impl Drop for Attempt {
    fn drop(&mut self) {
        // Also release the slot on task cancellation or panic.
        self.remove();
    }
}

#[cfg(test)]
mod tests;
