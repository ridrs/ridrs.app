// SPDX-License-Identifier: AGPL-3.0-or-later

//! HTTP ranges, bounded retries and validation of every response before publication.

use super::{Need, Stream};
use crate::partial::{checked_size, Request};
use futures_util::StreamExt;
use std::{ops::Range, sync::Arc};
use tokio::time::timeout;

impl Stream {
    /// Fetches `range` into the cache, again from where it stopped while it makes progress.
    pub(super) async fn fetch(self: Arc<Self>, id: u64, range: Range<u64>) {
        let mut at = range.start;
        let mut attempts = 0;
        let mut error = None;
        while at < range.end {
            if attempts > self.settings.retries {
                error = Some(error.unwrap_or_else(|| "no progress".to_owned()));
                break;
            }
            let (source, generation) = {
                let inner = self.inner.lock().unwrap();
                if !inner.live(id) {
                    return;
                }
                if inner.refused() {
                    break;
                }
                (inner.source.clone(), inner.generation)
            };
            let mut request = self.client.get(&source.url).header(
                reqwest::header::RANGE,
                format!("bytes={at}-{}", range.end - 1),
            );
            for (name, value) in &source.headers {
                request = request.header(name, value);
            }
            attempts += 1;
            let response = match timeout(self.settings.stall, request.send()).await {
                Ok(Ok(response)) => response,
                Ok(Err(e)) => {
                    error = Some(e.to_string());
                    continue;
                }
                Err(_) => {
                    error = Some("no answer".to_owned());
                    self.check_throttle(id);
                    continue;
                }
            };
            let status = response.status().as_u16();
            if status == 403 || status == 410 {
                let mut inner = self.inner.lock().unwrap();
                if inner.live(id) && inner.generation == generation {
                    inner.needs_url = Some(Need::Refused(status));
                    self.changed.notify_all();
                    self.tell(inner);
                }
                // A newer URL came meanwhile: ask again with it.
                continue;
            }
            if status != 206 {
                error = Some(format!("HTTP {status}"));
                continue;
            }
            let request = Request::Block {
                start: at,
                end: range.end,
                size: source.size,
            };
            if checked_size(response.headers(), request).is_none() {
                error = Some("invalid Content-Range or Content-Length".into());
                break;
            }
            let check_eof = response.content_length().is_none();
            let mut body = response.bytes_stream();
            loop {
                match timeout(self.settings.stall, body.next()).await {
                    Ok(Some(Ok(bytes))) => {
                        let n = bytes.len() as u64;
                        if n == 0 {
                            continue;
                        }
                        // A chunked response has no framing length. Do not publish the final
                        // bytes until its end is confirmed, even if the caller is already waiting.
                        if n > range.end - at
                            || (check_eof
                                && n == range.end - at
                                && !matches!(
                                    timeout(self.settings.stall, body.next()).await,
                                    Ok(None)
                                ))
                        {
                            error = Some("body does not match Content-Range".into());
                            attempts = self.settings.retries + 1;
                            break;
                        }
                        {
                            // Revocation and writing a checked chunk must be atomic. Aborting
                            // the async task alone cannot stop a chunk already being handled.
                            let mut inner = self.inner.lock().unwrap();
                            if !inner.live(id) || inner.generation != generation {
                                return;
                            }
                            if let Err(e) = self.write(at, &bytes) {
                                error = Some(e);
                                attempts = self.settings.retries + 1;
                                break;
                            }
                            inner.have.insert(at..at + n);
                            inner.rate.arrived += n;
                            self.changed.notify_all();
                        }
                        self.check_throttle(id);
                        at += n;
                        attempts = 0;
                        if at >= range.end {
                            break;
                        }
                    }
                    Ok(None) => break,
                    Ok(Some(Err(e))) => {
                        error = Some(e.to_string());
                        break;
                    }
                    Err(_) => {
                        error = Some(format!("no byte for {:?}", self.settings.stall));
                        self.check_throttle(id);
                        break;
                    }
                }
            }
        }
        {
            let mut inner = self.inner.lock().unwrap();
            if !inner.live(id) {
                return;
            }
            let fetch = inner
                .fetches
                .iter()
                .find(|f| f.id == id)
                .expect("live fetch");
            let waited = fetch.waited();
            if let (Some(error), true) = (error, at < range.end) {
                if waited {
                    let _ = fetch.failure.set(error);
                } else {
                    // Nothing more ahead until the next read names a window.
                    inner.window = None;
                }
            }
            inner.remove_fetch(id);
            self.pump(&mut inner);
            self.changed.notify_all();
            // The last gap can also be filled by the read-ahead, without a waiting read.
            if !waited && inner.have.gaps(&(0..inner.source.size)).next().is_none() {
                self.tell(inner);
            }
        }
        self.save(false);
    }
}
