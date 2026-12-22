// SPDX-License-Identifier: AGPL-3.0-or-later

//! Videos streamed into a cache on the device (ADR 0178): a media path whose bytes come from a URL
//! by range. A read waits until its bytes are in the cache; a read may name a window ahead, which
//! the stream fetches in chunks behind it. The stream says when it needs a new URL.
//!
//! The cache is a file of the stream's size with `<cache>.ranges.json` beside it, the ranges it
//! holds. Bytes are written as they arrive; the list is saved whenever a fetch ends.

use std::collections::HashMap;
use std::fs::File;
use std::io::Write;
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use rangemap::RangeSet;
use tokio::runtime::Handle;
use tokio::task::AbortHandle;

mod cache;
mod measurement;
mod network;
mod planning;
#[cfg(test)]
pub(crate) mod tests;

use cache::{checked_intervals, open_cache};
use measurement::Rate;

/// Where a stream's bytes come from.
#[derive(Clone, Debug)]
pub struct Source {
    pub url: String,
    pub size: u64,
    pub headers: Vec<(String, String)>,
    /// When the URL stops working, where the source says so.
    pub expires: Option<SystemTime>,
    /// The least rate in bytes per second the stream should reach while it fetches.
    pub min_rate: Option<u64>,
}

/// Why a stream needs a new URL.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Need {
    /// The URL expires within `Settings::renew_before`.
    Expiring,
    /// The source refused the URL with this status (403 or 410).
    Refused(u16),
    /// The chunks came slower than the source's `min_rate` for `Settings::throttle_window`.
    Throttled,
}

/// What a stream holds and needs.
#[derive(Clone, Debug, PartialEq)]
pub struct State {
    pub size: u64,
    pub cached: u64,
    pub bytes_per_second: Option<u64>,
    pub buffering: bool,
    pub interrupted: bool,
    pub needs_url: Option<Need>,
    pub failed: Option<String>,
}

/// Why a read got no bytes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReadError {
    Closed,
    Failed(String),
    TimedOut,
}

/// The stream's numbers; the defaults are ADR 0178's.
#[derive(Clone, Debug)]
pub struct Settings {
    /// The size of a chunk read ahead.
    pub chunk: u64,
    /// How many chunks ahead are fetched at a time.
    pub parallel: usize,
    /// The least a read the player waits for fetches.
    pub min_fetch: u64,
    /// A request without a byte for this long is made again.
    pub stall: Duration,
    /// How often a request is made again without progress before it fails.
    pub retries: u32,
    pub throttle_window: Duration,
    pub renew_before: Duration,
    /// How long a read waits for its bytes, a new URL included.
    pub read_timeout: Duration,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            chunk: 8 * 1024 * 1024,
            parallel: 2,
            min_fetch: 1024 * 1024,
            stall: Duration::from_secs(5),
            retries: 3,
            throttle_window: Duration::from_secs(20),
            renew_before: Duration::from_secs(30 * 60),
            read_timeout: Duration::from_secs(30),
        }
    }
}

type OnChange = Box<dyn Fn(&State) + Send + Sync>;

/// The streams of the app, by media path.
pub struct Streams {
    client: reqwest::Client,
    runtime: Handle,
    settings: Settings,
    streams: Mutex<HashMap<String, Arc<Stream>>>,
    /// Opening, closing and shutdown must serialize access to the cache files.
    exiting: Mutex<bool>,
}

impl Streams {
    pub fn new(client: reqwest::Client, runtime: Handle, settings: Settings) -> Self {
        Self {
            client,
            runtime,
            settings,
            streams: Mutex::new(HashMap::new()),
            exiting: Mutex::new(false),
        }
    }

    fn get(&self, path: &str) -> Option<Arc<Stream>> {
        self.streams.lock().unwrap().get(path).cloned()
    }

    fn admit(&self) -> Result<MutexGuard<'_, bool>, String> {
        let exiting = self.exiting.lock().map_err(|e| e.to_string())?;
        if *exiting {
            return Err("The app is exiting".into());
        }
        Ok(exiting)
    }

    /// Revoke all pending writes, wake readers and publish checked ranges before exit.
    pub fn end_all(&self) {
        let mut exiting = self.exiting.lock().unwrap_or_else(|e| e.into_inner());
        *exiting = true;
        let streams = std::mem::take(&mut *self.streams.lock().unwrap_or_else(|e| e.into_inner()));
        for stream in streams.into_values() {
            stream.close();
        }
    }

    /// Opens a stream at `path`, cached in `cache`. Reports waiting reads, throughput, URL needs and failures.
    /// A stream already open at `path` is closed first.
    pub fn open(
        &self,
        path: &str,
        cache: &Path,
        source: Source,
        on_change: impl Fn(&State) + Send + Sync + 'static,
    ) -> Result<(), String> {
        let _guard = self.admit()?;
        self.close_current(path);
        let (file, have) = open_cache(cache, source.size)?;
        self.attach(path, cache, source, file, have, on_change);
        Ok(())
    }

    /// The range set serializes a complete file as one interval. A length alone is
    /// insufficient. Leave partial caches untouched for the next online open.
    pub fn open_cached(&self, path: &str, cache: &Path) -> Result<Option<u64>, String> {
        let _guard = self.admit()?;
        let Ok(file) = File::open(cache) else {
            return Ok(None);
        };
        let size = file.metadata().map_err(|e| e.to_string())?.len();
        let Some(have) = checked_intervals(cache, size) else {
            return Ok(None);
        };
        if size == 0 || have.gaps(&(0..size)).next().is_some() {
            return Ok(None);
        }
        self.close_current(path);
        // No holes, expiry or read-ahead left to fetch. This source is never requested.
        let source = Source {
            url: String::new(),
            size,
            headers: vec![],
            expires: None,
            min_rate: None,
        };
        self.attach(path, cache, source, file, have, |_| {});
        Ok(Some(size))
    }

    fn attach(
        &self,
        path: &str,
        cache: &Path,
        source: Source,
        file: File,
        have: RangeSet<u64>,
        on_change: impl Fn(&State) + Send + Sync + 'static,
    ) {
        let stream = Arc::new(Stream {
            cache: cache.to_path_buf(),
            file: Mutex::new(file),
            saving: Mutex::new(()),
            inner: Mutex::new(Inner {
                source,
                generation: 0,
                waiting: 0,
                interrupted: false,
                have,
                fetches: Vec::new(),
                next_id: 0,
                window: None,
                needs_url: None,
                failed: None,
                closed: false,
                rate: Rate::default(),
            }),
            changed: Condvar::new(),
            settings: self.settings.clone(),
            client: self.client.clone(),
            runtime: self.runtime.clone(),
            on_change: Box::new(on_change),
        });
        stream.watch_expiry(0);
        self.streams.lock().unwrap().insert(path.to_owned(), stream);
    }

    /// Gives the stream at `path` a new URL. One of another size fails the stream.
    pub fn renew(&self, path: &str, source: Source) -> Result<(), String> {
        self.get(path)
            .ok_or_else(|| format!("no stream at \"{path}\""))?
            .renew(source)
    }

    /// Closes the stream at `path`, keeping its cache, which counts as used now.
    pub fn close(&self, path: &str) {
        let _guard = self.exiting.lock().unwrap();
        self.close_current(path);
    }

    fn close_current(&self, path: &str) {
        if let Some(stream) = self.streams.lock().unwrap().remove(path) {
            stream.close();
            if let Ok(file) = stream.file.lock() {
                let _ = file.set_modified(std::time::SystemTime::now());
            }
        }
    }

    /// The caches of the streams that are open: none of them leaves the cache (`stream_cache`).
    pub fn caches(&self) -> Vec<PathBuf> {
        self.streams
            .lock()
            .unwrap()
            .values()
            .map(|stream| stream.cache.clone())
            .collect()
    }

    /// The size of the stream at `path`, if there is one.
    pub fn size(&self, path: &str) -> Option<u64> {
        self.get(path)
            .map(|stream| stream.inner.lock().unwrap().source.size)
    }

    pub fn state(&self, path: &str) -> Option<State> {
        self.get(path)
            .map(|stream| stream.inner.lock().unwrap().state())
    }

    /// `length` bytes from `start`, once they are in the cache; then reads `read_ahead` bytes ahead.
    /// Blocks: never call it on the runtime's threads.
    pub fn read(
        &self,
        path: &str,
        start: u64,
        length: u64,
        read_ahead: u64,
    ) -> Result<Vec<u8>, ReadError> {
        let stream = self.get(path).ok_or(ReadError::Closed)?;
        let mut inner = stream.inner.lock().unwrap();
        let end = start.saturating_add(length).min(inner.source.size);
        if start >= end || inner.have.gaps(&(start..end)).next().is_none() {
            drop(inner);
            return stream.read(start, length, read_ahead);
        }
        // Only a missing range requested by the player counts. Speculative reads and
        // filling gaps for a permanent download never turn on the buffering notice.
        inner.waiting += 1;
        if inner.waiting == 1 {
            stream.tell(inner);
        } else {
            drop(inner);
        }
        let result = stream.read(start, length, read_ahead);
        let mut inner = stream.inner.lock().unwrap();
        inner.waiting -= 1;
        stream.pump(&mut inner);
        inner.interrupted = result.is_err();
        if inner.waiting == 0 || inner.interrupted {
            stream.tell(inner);
        }
        result
    }

    /// Warm a new stream in the range cache. The caller only needs the rate, so no
    /// video bytes are read back from disk or transferred to the WebView (ADR 0201).
    /// Like read(), this waits for the network and runs on a blocking worker.
    pub fn probe(&self, path: &str, bytes: u64) -> Result<u64, ReadError> {
        let stream = self.get(path).ok_or(ReadError::Closed)?;
        let (limit, before) = {
            let inner = stream.inner.lock().unwrap();
            (bytes.min(inner.source.size), inner.have.clone())
        };
        let began = Instant::now();
        let mut received = 0;
        while received < limit {
            // A small first range lets a slow connection finish its sample early.
            let chunk: u64 = (if received == 0 { 2 } else { 8 }) * 1024 * 1024;
            received = stream.ensure_cached(received, chunk.min(limit - received), 0, None)?;
            if began.elapsed() >= Duration::from_secs(4) {
                break;
            }
        }
        // Only gaps that were filled during this call are a network sample. Zero means no sample.
        let fetched: u64 = before.gaps(&(0..received)).map(|r| r.end - r.start).sum();
        if fetched == 0 {
            return Ok(0);
        }
        Ok(((fetched as f64 / began.elapsed().as_secs_f64().max(0.001)) as u64).max(1))
    }

    /// Copy in bounded blocks beside the destination (which can be on a share). A sparse
    /// file's length says nothing about completeness. The same range reader as playback
    /// waits for in-flight bytes and fetches only gaps, including after cancellation.
    pub fn save_stream(
        &self,
        path: &str,
        target: &Path,
        cancelled: impl Fn() -> bool,
        mut progress: impl FnMut(u64, Option<u64>),
    ) -> Result<(), String> {
        let stream = self.get(path).ok_or("stream closed")?;
        let size = stream.inner.lock().unwrap().source.size;
        if size == 0 || target.exists() {
            return Err("empty stream or download already present".into());
        }
        let name = target
            .file_name()
            .ok_or("missing video name")?
            .to_string_lossy();
        // A crash can leave a hidden staging file. Never follow a pre-existing link or
        // overwrite another writer's staging file.
        let mut suffix = 0;
        let (part, mut out) = loop {
            let part = target.with_file_name(format!(".{name}.offline-{suffix}.part"));
            match File::create_new(&part) {
                Ok(file) => break (part, file),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => suffix += 1,
                Err(e) => return Err(e.to_string()),
            }
        };
        let copy = || -> Result<(), String> {
            let mut at = 0;
            while at < size {
                if cancelled() {
                    return Err("cancelled".into());
                }
                let length = (size - at).min(4 * 1024 * 1024);
                let bytes = stream
                    .read_cancellable(at, length, 0, Some(&cancelled))
                    .map_err(|e| format!("stream read: {e:?}"))?;
                out.write_all(&bytes).map_err(|e| e.to_string())?;
                at += length;
                progress(at, Some(size));
            }
            crate::flush::flush(&out).map_err(|e| e.to_string())?;
            drop(out);
            if cancelled() || stream.inner.lock().unwrap().closed {
                return Err("stream save stopped".into());
            }
            std::fs::rename(&part, target).map_err(|e| e.to_string())
        };
        let result = copy();
        if result.is_err() {
            let _ = std::fs::remove_file(part);
        }
        result
    }

    #[cfg(test)]
    fn holds(&self, path: &str, range: Range<u64>) -> bool {
        self.get(path).is_some_and(|stream| {
            stream
                .inner
                .lock()
                .unwrap()
                .have
                .gaps(&range)
                .next()
                .is_none()
        })
    }
}

struct Stream {
    cache: PathBuf,
    file: Mutex<File>,
    /// One save of the ranges at a time.
    saving: Mutex<()>,
    inner: Mutex<Inner>,
    changed: Condvar,
    settings: Settings,
    client: reqwest::Client,
    runtime: Handle,
    on_change: OnChange,
}

struct Inner {
    source: Source,
    /// Counts the URLs: an answer to an older one does not change the need.
    generation: u64,
    waiting: usize,
    interrupted: bool,
    have: RangeSet<u64>,
    fetches: Vec<Fetch>,
    next_id: u64,
    window: Option<Range<u64>>,
    needs_url: Option<Need>,
    failed: Option<String>,
    closed: bool,
    rate: Rate,
}

// One reference per fetch and one per waiting reader. Only changed while holding
// the stream lock. An abandoned read leaves no pending error in the stream.
type Failure = Arc<OnceLock<String>>;

struct Fetch {
    id: u64,
    range: Range<u64>,
    failure: Failure,
    abort: Option<AbortHandle>,
}

impl Fetch {
    fn waited(&self) -> bool {
        Arc::strong_count(&self.failure) > 1
    }
}

impl Inner {
    fn state(&self) -> State {
        State {
            size: self.source.size,
            bytes_per_second: None,
            buffering: self.waiting > 0,
            interrupted: self.interrupted,
            cached: self.have.iter().map(|r| r.end - r.start).sum(),
            needs_url: self.needs_url.clone(),
            failed: self.failed.clone(),
        }
    }

    fn refused(&self) -> bool {
        matches!(self.needs_url, Some(Need::Refused(_)))
    }
}
impl Stream {
    /// Calls `on_change` with the state, outside the lock.
    fn tell(&self, inner: MutexGuard<'_, Inner>) {
        let state = inner.state();
        drop(inner);
        (self.on_change)(&state);
    }

    /// Wait for the requested range and return its exclusive end, clipped to the file.
    fn ensure_cached(
        self: &Arc<Self>,
        start: u64,
        length: u64,
        read_ahead: u64,
        cancelled: Option<&dyn Fn() -> bool>,
    ) -> Result<u64, ReadError> {
        let deadline = Instant::now() + self.settings.read_timeout;
        let mut inner = self.inner.lock().unwrap();
        let size = inner.source.size;
        let end = start.saturating_add(length).min(size);
        let mut mine: Vec<Failure> = Vec::new();
        loop {
            if cancelled.is_some_and(|stop| stop()) {
                inner.abandon(mine);
                return Err(ReadError::Failed("cancelled".into()));
            }
            if inner.closed {
                return Err(ReadError::Closed);
            }
            if let Some(failed) = &inner.failed {
                return Err(ReadError::Failed(failed.clone()));
            }
            if start >= end || inner.have.gaps(&(start..end)).next().is_none() {
                break;
            }
            if let Some(error) = mine.iter().find_map(|failure| failure.get()).cloned() {
                inner.abandon(mine);
                return Err(ReadError::Failed(error));
            }
            // A read can start inside a preload or join an offline copy. A second
            // reader seeking away must not cancel the request under the first one.
            for fetch in &inner.fetches {
                if fetch.range.start < end
                    && fetch.range.end > start
                    && !mine.iter().any(|f| Arc::ptr_eq(f, &fetch.failure))
                {
                    mine.push(fetch.failure.clone());
                }
            }
            if cancelled.is_none() {
                self.cancel_outside(&mut inner, &(start..end));
                if inner
                    .window
                    .as_ref()
                    .is_some_and(|w| w.end <= start || w.start >= end)
                {
                    inner.window = None;
                }
            }
            if let Some(range) = inner.next_range(start..end, self.settings.min_fetch) {
                mine.push(self.start_fetch(&mut inner, range));
                continue;
            }
            let now = Instant::now();
            if now >= deadline {
                inner.abandon(mine);
                return Err(ReadError::TimedOut);
            }
            // Saving can stop independently of the player sharing this cache and its requests.
            let wait = if cancelled.is_some() {
                (deadline - now).min(Duration::from_millis(50))
            } else {
                deadline - now
            };
            inner = self.changed.wait_timeout(inner, wait).unwrap().0;
        }
        drop(mine);
        if read_ahead > 0 && end < size {
            self.set_window(&mut inner, end..end.saturating_add(read_ahead).min(size));
        }
        Ok(end)
    }

    fn read(
        self: &Arc<Self>,
        start: u64,
        length: u64,
        read_ahead: u64,
    ) -> Result<Vec<u8>, ReadError> {
        self.read_cancellable(start, length, read_ahead, None)
    }

    fn read_cancellable(
        self: &Arc<Self>,
        start: u64,
        length: u64,
        read_ahead: u64,
        cancelled: Option<&dyn Fn() -> bool>,
    ) -> Result<Vec<u8>, ReadError> {
        let end = self.ensure_cached(start, length, read_ahead, cancelled)?;
        self.cached_bytes(start, end)
    }
    /// Says `Expiring` `renew_before` ahead of the URL's end, unless another URL came meanwhile.
    fn watch_expiry(self: &Arc<Self>, generation: u64) {
        let Some(expires) = self.inner.lock().unwrap().source.expires else {
            return;
        };
        let at = expires
            .checked_sub(self.settings.renew_before)
            .unwrap_or(SystemTime::UNIX_EPOCH);
        let wait = at
            .duration_since(SystemTime::now())
            .unwrap_or(Duration::ZERO);
        let stream = Arc::downgrade(self);
        self.runtime.spawn(async move {
            tokio::time::sleep(wait).await;
            let Some(stream) = stream.upgrade() else {
                return;
            };
            let mut inner = stream.inner.lock().unwrap();
            if inner.generation == generation && !inner.closed && inner.needs_url.is_none() {
                inner.needs_url = Some(Need::Expiring);
                stream.tell(inner);
            }
        });
    }

    fn renew(self: &Arc<Self>, source: Source) -> Result<(), String> {
        let mut inner = self.inner.lock().unwrap();
        if inner.closed {
            return Err("stream closed".into());
        }
        inner.abort_all();
        if source.size != inner.source.size {
            let failed = format!(
                "the new URL's size is {}, not {}",
                source.size, inner.source.size
            );
            inner.failed = Some(failed.clone());
            self.changed.notify_all();
            self.tell(inner);
            return Err(failed);
        }
        inner.source = source;
        inner.generation += 1;
        let generation = inner.generation;
        inner.needs_url = None;
        inner.rate = Rate::default();
        self.pump(&mut inner);
        self.changed.notify_all();
        self.tell(inner);
        self.watch_expiry(generation);
        Ok(())
    }

    fn close(&self) {
        {
            let mut inner = self.inner.lock().unwrap();
            inner.closed = true;
            inner.abort_all();
            self.changed.notify_all();
        }
        self.save(true);
    }
}
