// SPDX-License-Identifier: AGPL-3.0-or-later

//! Videos streamed into a cache on the device (ADR 0178): a media path whose bytes come from a URL
//! by range. A read waits until its bytes are in the cache; a read may name a window ahead, which
//! the stream fetches in chunks behind it. The stream says when it needs a new URL.
//!
//! The cache is a file of the stream's size with `<cache>.ranges.json` beside it, the ranges it
//! holds. Bytes are written as they arrive; the list is saved whenever a fetch ends.

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use futures_util::StreamExt;
use rangemap::RangeSet;
use tokio::runtime::Handle;
use tokio::task::AbortHandle;
use tokio::time::timeout;

use crate::partial::{checked_size, Request};

// Earlier indices knew offsets but did not check which interval the server actually returned.
const CACHE_VERSION: u64 = 2;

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
}

impl Streams {
    pub fn new(client: reqwest::Client, runtime: Handle, settings: Settings) -> Self {
        Self { client, runtime, settings, streams: Mutex::new(HashMap::new()) }
    }

    fn get(&self, path: &str) -> Option<Arc<Stream>> {
        self.streams.lock().unwrap().get(path).cloned()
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
        self.close(path);
        let (file, have) = open_cache(cache, source.size)?;
        self.attach(path, cache, source, file, have, on_change);
        Ok(())
    }

    /// The range set serializes a complete file as one interval. A length alone is
    /// insufficient. Leave partial caches untouched for the next online open.
    pub fn open_cached(&self, path: &str, cache: &Path) -> Result<Option<u64>, String> {
        let Ok(file) = File::open(cache) else { return Ok(None) };
        let size = file.metadata().map_err(|e| e.to_string())?.len();
        let Some(have) = checked_intervals(cache, size) else { return Ok(None) };
        if size == 0 || have.gaps(&(0..size)).next().is_some() {
            return Ok(None);
        }
        self.close(path);
        // No holes, expiry or read-ahead left to fetch. This source is never requested.
        let source = Source { url: String::new(), size, headers: vec![], expires: None, min_rate: None };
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
                errors: HashMap::new(),
                arrived: 0,
                busy: Duration::ZERO,
                busy_since: None,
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
        self.get(path).ok_or_else(|| format!("no stream at \"{path}\""))?.renew(source)
    }

    /// Closes the stream at `path`, keeping its cache, which counts as used now.
    pub fn close(&self, path: &str) {
        if let Some(stream) = self.streams.lock().unwrap().remove(path) {
            stream.close();
            if let Ok(file) = stream.file.lock() {
                let _ = file.set_modified(std::time::SystemTime::now());
            }
        }
    }

    /// The caches of the streams that are open: none of them leaves the cache (`stream_cache`).
    pub fn caches(&self) -> Vec<PathBuf> {
        self.streams.lock().unwrap().values().map(|stream| stream.cache.clone()).collect()
    }

    /// The size of the stream at `path`, if there is one.
    pub fn size(&self, path: &str) -> Option<u64> {
        self.get(path).map(|stream| stream.inner.lock().unwrap().source.size)
    }

    pub fn state(&self, path: &str) -> Option<State> {
        self.get(path).map(|stream| stream.inner.lock().unwrap().state())
    }

    /// `length` bytes from `start`, once they are in the cache; then reads `read_ahead` bytes ahead.
    /// Blocks: never call it on the runtime's threads.
    pub fn read(&self, path: &str, start: u64, length: u64, read_ahead: u64) -> Result<Vec<u8>, ReadError> {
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
        let name = target.file_name().ok_or("missing video name")?.to_string_lossy();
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
                let bytes = stream.read_cancellable(at, length, 0, Some(&cancelled)).map_err(|e| format!("stream read: {e:?}"))?;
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
        self.get(path).is_some_and(|stream| stream.inner.lock().unwrap().have.gaps(&range).next().is_none())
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
    /// Why a fetch a read waits for failed, by the fetch's id.
    errors: HashMap<u64, String>,
    /// Bytes received over the current throttle window.
    arrived: u64,
    /// Time spent fetching, excluding idle time between bursts.
    busy: Duration,
    busy_since: Option<Instant>,
}

struct Fetch {
    id: u64,
    range: Range<u64>,
    /// A read waits for it.
    waited: bool,
    abort: Option<AbortHandle>,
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

    /// What the cache holds or is being fetched.
    fn covered(&self) -> RangeSet<u64> {
        let mut covered = self.have.clone();
        for fetch in &self.fetches {
            covered.insert(fetch.range.clone());
        }
        covered
    }

    fn refused(&self) -> bool {
        matches!(self.needs_url, Some(Need::Refused(_)))
    }

    fn remove_fetch(&mut self, id: u64) {
        self.fetches.retain(|f| f.id != id);
        if self.fetches.is_empty() {
            if let Some(since) = self.busy_since.take() {
                self.busy += since.elapsed();
            }
        }
    }

    /// One rate per window of network activity. Idle time and cached reads never count.
    fn measure(&mut self, window: Duration) -> Option<u64> {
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

/// Only trust checked ranges of this representation. A malformed index is rebuilt on demand.
fn checked_intervals(cache: &Path, size: u64) -> Option<RangeSet<u64>> {
    #[derive(serde::Deserialize)]
    struct Index {
        version: u64,
        size: u64,
        ranges: Vec<[u64; 2]>,
    }
    let bytes = std::fs::read(ranges_file(cache)).ok()?;
    let index: Index = serde_json::from_slice(&bytes).ok()?;
    if index.version != CACHE_VERSION || index.size != size {
        return None;
    }
    let mut have = RangeSet::new();
    let mut last = 0;
    for [start, end] in index.ranges {
        if start < last || start >= end || end > size {
            return None;
        }
        have.insert(start..end);
        last = end;
    }
    Some(have)
}

/// The cache file of `size` bytes and the ranges it holds: none, unless its list is of that size.
fn open_cache(cache: &Path, size: u64) -> Result<(File, RangeSet<u64>), String> {
    if let Some(directory) = cache.parent() {
        std::fs::create_dir_all(directory).map_err(|e| e.to_string())?;
    }
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(cache)
        .map_err(|e| format!("{}: {e}", cache.display()))?;
    // Opened counts as used: the cache read longest ago leaves first (`stream_cache`).
    let _ = file.set_modified(std::time::SystemTime::now());
    let length = file.metadata().map_err(|e| e.to_string())?.len();
    if length == size {
        if let Some(have) = checked_intervals(cache, size) {
            return Ok((file, have));
        }
    }
    // Discard the old index first. A crash during resize cannot make stale ranges valid again.
    match std::fs::remove_file(ranges_file(cache)) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    file.set_len(0).map_err(|e| e.to_string())?;
    file.set_len(size).map_err(|e| e.to_string())?;
    Ok((file, RangeSet::new()))
}

fn ranges_file(cache: &Path) -> PathBuf {
    let mut name = cache.as_os_str().to_owned();
    name.push(".ranges.json");
    PathBuf::from(name)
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
        self: &Arc<Self>, start: u64, length: u64, read_ahead: u64, cancelled: Option<&dyn Fn() -> bool>,
    ) -> Result<u64, ReadError> {
        let deadline = Instant::now() + self.settings.read_timeout;
        let mut inner = self.inner.lock().unwrap();
        let size = inner.source.size;
        let end = start.saturating_add(length).min(size);
        let mut mine = Vec::new();
        loop {
            if cancelled.is_some_and(|stop| stop()) {
                return Err(ReadError::Failed("cancelled".into()));
            }
            if inner.closed {
                return Err(ReadError::Closed);
            }
            if let Some(failed) = &inner.failed {
                return Err(ReadError::Failed(failed.clone()));
            }
            if let Some(error) = mine.iter().find_map(|id| inner.errors.remove(id)) {
                return Err(ReadError::Failed(error));
            }
            if start >= end || inner.have.gaps(&(start..end)).next().is_none() {
                break;
            }
            let covered = inner.covered();
            if let (Some(gap), false) = (covered.gaps(&(start..end)).next(), inner.refused()) {
                // At least `min_fetch`, up to what is held or fetched after it.
                let free = covered.gaps(&(gap.start..size)).next().map_or(gap.end, |free| free.end);
                let until = gap.end.max(gap.start + self.settings.min_fetch).min(free);
                mine.push(self.start_fetch(&mut inner, gap.start..until, true));
                continue;
            }
            let now = Instant::now();
            if now >= deadline {
                return Err(ReadError::TimedOut);
            }
            // Saving can stop independently of the player sharing this cache and its requests.
            let wait = if cancelled.is_some() { (deadline - now).min(Duration::from_millis(50)) } else { deadline - now };
            inner = self.changed.wait_timeout(inner, wait).unwrap().0;
        }
        if read_ahead > 0 && end < size {
            self.set_window(&mut inner, end..end.saturating_add(read_ahead).min(size));
        }
        Ok(end)
    }

    fn read(self: &Arc<Self>, start: u64, length: u64, read_ahead: u64) -> Result<Vec<u8>, ReadError> {
        self.read_cancellable(start, length, read_ahead, None)
    }

    fn read_cancellable(
        self: &Arc<Self>, start: u64, length: u64, read_ahead: u64, cancelled: Option<&dyn Fn() -> bool>,
    ) -> Result<Vec<u8>, ReadError> {
        let end = self.ensure_cached(start, length, read_ahead, cancelled)?;
        let mut body = vec![0; end.saturating_sub(start) as usize];
        let mut file = self.file.lock().unwrap();
        file.seek(SeekFrom::Start(start))
            .and_then(|_| file.read_exact(&mut body))
            .map_err(|e| ReadError::Failed(e.to_string()))?;
        Ok(body)
    }

    /// Reads `window` ahead; chunks ahead outside it stop, keeping what they brought.
    fn set_window(self: &Arc<Self>, inner: &mut Inner, window: Range<u64>) {
        let outside: Vec<u64> = inner
            .fetches
            .iter()
            .filter(|f| !f.waited && (f.range.end <= window.start || f.range.start >= window.end))
            .map(|f| f.id)
            .collect();
        for id in outside {
            if let Some(abort) = inner.fetches.iter().find(|f| f.id == id).and_then(|f| f.abort.clone()) {
                abort.abort();
            }
            inner.remove_fetch(id);
        }
        inner.window = Some(window);
        self.pump(inner);
    }

    /// Starts chunks of the window ahead, `parallel` at a time, while no read waits for a fetch.
    fn pump(self: &Arc<Self>, inner: &mut Inner) {
        if inner.closed || inner.failed.is_some() || inner.refused() || inner.fetches.iter().any(|f| f.waited) {
            return;
        }
        let Some(window) = inner.window.clone() else { return };
        while inner.fetches.iter().filter(|f| !f.waited).count() < self.settings.parallel {
            let Some(gap) = inner.covered().gaps(&window).next() else { break };
            let chunk = gap.start..(gap.start + self.settings.chunk).min(gap.end);
            self.start_fetch(inner, chunk, false);
        }
    }

    fn start_fetch(self: &Arc<Self>, inner: &mut Inner, range: Range<u64>, waited: bool) -> u64 {
        let id = inner.next_id;
        inner.next_id += 1;
        if inner.fetches.is_empty() {
            inner.busy_since = Some(Instant::now());
        }
        inner.fetches.push(Fetch { id, range: range.clone(), waited, abort: None });
        let task = self.runtime.spawn(self.clone().fetch(id, range, waited));
        if let Some(fetch) = inner.fetches.iter_mut().find(|f| f.id == id) {
            fetch.abort = Some(task.abort_handle());
        }
        id
    }

    /// Fetches `range` into the cache, again from where it stopped while it makes progress.
    async fn fetch(self: Arc<Self>, id: u64, range: Range<u64>, waited: bool) {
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
                if inner.closed || inner.failed.is_some() || inner.refused() {
                    break;
                }
                (inner.source.clone(), inner.generation)
            };
            let mut request = self
                .client
                .get(&source.url)
                .header(reqwest::header::RANGE, format!("bytes={at}-{}", range.end - 1));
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
                    self.check_throttle();
                    continue;
                }
            };
            let status = response.status().as_u16();
            if status == 403 || status == 410 {
                let mut inner = self.inner.lock().unwrap();
                if inner.generation == generation {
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
            let request = Request::Block { start: at, end: range.end, size: source.size };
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
                        if n > range.end - at || (check_eof && n == range.end - at
                            && !matches!(timeout(self.settings.stall, body.next()).await, Ok(None))) {
                            error = Some("body does not match Content-Range".into());
                            attempts = self.settings.retries + 1;
                            break;
                        }
                        if let Err(e) = self.write(at, &bytes) {
                            error = Some(e);
                            attempts = self.settings.retries + 1;
                            break;
                        }
                        {
                            let mut inner = self.inner.lock().unwrap();
                            inner.have.insert(at..at + n);
                            inner.arrived += n;
                            self.changed.notify_all();
                        }
                        self.check_throttle();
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
                        self.check_throttle();
                        break;
                    }
                }
            }
        }
        {
            let mut inner = self.inner.lock().unwrap();
            inner.remove_fetch(id);
            if let (Some(error), true) = (error, at < range.end) {
                if waited {
                    inner.errors.insert(id, error);
                } else {
                    // Nothing more ahead until the next read names a window.
                    inner.window = None;
                }
            }
            self.pump(&mut inner);
            self.changed.notify_all();
            // The last gap can also be filled by the read-ahead, without a waiting read.
            if !waited && inner.have.gaps(&(0..inner.source.size)).next().is_none() {
                self.tell(inner);
            }
        }
        self.save();
    }

    fn write(&self, at: u64, bytes: &[u8]) -> Result<(), String> {
        let mut file = self.file.lock().unwrap();
        file.seek(SeekFrom::Start(at)).and_then(|_| file.write_all(bytes)).map_err(|e| e.to_string())
    }

    fn check_throttle(&self) {
        let mut inner = self.inner.lock().unwrap();
        let Some(rate) = inner.measure(self.settings.throttle_window) else { return };
        if inner.needs_url.is_some() && inner.needs_url != Some(Need::Throttled) {
            return;
        }
        inner.needs_url = inner.source.min_rate.filter(|min| rate < *min).map(|_| Need::Throttled);
        let mut state = inner.state();
        state.bytes_per_second = Some(rate);
        drop(inner);
        (self.on_change)(&state);
    }

    /// Says `Expiring` `renew_before` ahead of the URL's end, unless another URL came meanwhile.
    fn watch_expiry(self: &Arc<Self>, generation: u64) {
        let Some(expires) = self.inner.lock().unwrap().source.expires else { return };
        let at = expires.checked_sub(self.settings.renew_before).unwrap_or(SystemTime::UNIX_EPOCH);
        let wait = at.duration_since(SystemTime::now()).unwrap_or(Duration::ZERO);
        let stream = Arc::downgrade(self);
        self.runtime.spawn(async move {
            tokio::time::sleep(wait).await;
            let Some(stream) = stream.upgrade() else { return };
            let mut inner = stream.inner.lock().unwrap();
            if inner.generation == generation && !inner.closed && inner.needs_url.is_none() {
                inner.needs_url = Some(Need::Expiring);
                stream.tell(inner);
            }
        });
    }

    fn renew(self: &Arc<Self>, source: Source) -> Result<(), String> {
        let mut inner = self.inner.lock().unwrap();
        if source.size != inner.source.size {
            let failed = format!("the new URL's size is {}, not {}", source.size, inner.source.size);
            inner.failed = Some(failed.clone());
            self.changed.notify_all();
            self.tell(inner);
            return Err(failed);
        }
        inner.source = source;
        inner.generation += 1;
        let generation = inner.generation;
        inner.needs_url = None;
        inner.arrived = 0;
        inner.busy = Duration::ZERO;
        inner.busy_since = if inner.fetches.is_empty() { None } else { Some(Instant::now()) };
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
            for fetch in inner.fetches.drain(..) {
                if let Some(abort) = fetch.abort {
                    abort.abort();
                }
            }
            self.changed.notify_all();
        }
        self.save();
    }

    /// Saves the ranges the cache holds beside it.
    fn save(&self) {
        let _one = self.saving.lock().unwrap();
        let (size, ranges) = {
            let inner = self.inner.lock().unwrap();
            (inner.source.size, inner.have.iter().map(|r| [r.start, r.end]).collect::<Vec<_>>())
        };
        let list = serde_json::json!({ "version": CACHE_VERSION, "size": size, "ranges": ranges });
        let target = ranges_file(&self.cache);
        let mut part = target.as_os_str().to_owned();
        part.push(".part");
        let part = PathBuf::from(part);
        if std::fs::write(&part, list.to_string()).is_ok() {
            let _ = std::fs::rename(&part, &target);
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex, OnceLock};
    use std::time::Instant;

    /// A source like YouTube's: ranges of `bytes` at `/v?t=<token>`; another token is refused with 403.
    /// It can hang once after some bytes, and send at a limited rate.
    pub(crate) struct Server {
        pub bytes: Vec<u8>,
        pub token: String,
        wrong_interval: bool,
        pub hang_once_after: Option<usize>,
        pub rate: Option<u64>,
        pub requests: Vec<(String, u64, u64)>,
        pub in_flight: usize,
        pub max_in_flight: usize,
    }

    pub(crate) const SIZE: usize = 1024 * 1024;

    pub(crate) fn data() -> Vec<u8> {
        (0..SIZE as u32).map(|i| (i % 251) as u8 ^ (i >> 12) as u8).collect()
    }

    pub(crate) fn server() -> Arc<Mutex<Server>> {
        Arc::new(Mutex::new(Server {
            bytes: data(),
            token: "a".into(),
            wrong_interval: false,
            hang_once_after: None,
            rate: None,
            requests: vec![],
            in_flight: 0,
            max_in_flight: 0,
        }))
    }

    /// Serves `server`; the URL without its token.
    pub(crate) fn serve(server: Arc<Mutex<Server>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let server = server.clone();
                std::thread::spawn(move || answer(stream.unwrap(), &server));
            }
        });
        format!("http://{address}/v?t=")
    }

    fn answer(mut stream: std::net::TcpStream, server: &Mutex<Server>) {
        let mut request = Vec::new();
        let mut buffer = [0u8; 1024];
        while !request.windows(4).any(|w| w == b"\r\n\r\n") {
            let Ok(n) = stream.read(&mut buffer) else { return };
            if n == 0 {
                return;
            }
            request.extend_from_slice(&buffer[..n]);
        }
        let text = String::from_utf8_lossy(&request).to_lowercase();
        let token = text.split_whitespace().nth(1).and_then(|p| p.split("t=").nth(1)).unwrap_or("").to_owned();
        let range = text.lines().find_map(|l| l.strip_prefix("range: bytes=").map(|v| v.trim().to_owned()));
        let (body, hang, rate) = {
            let mut s = server.lock().unwrap();
            let len = s.bytes.len() as u64;
            let (from, to) = match range.as_deref().and_then(|r| r.split_once('-')) {
                Some((a, b)) => (a.parse().unwrap(), b.parse().unwrap_or(len - 1).min(len - 1)),
                None => (0, len - 1),
            };
            s.requests.push((token.clone(), from, to));
            if token != s.token {
                drop(s);
                let _ = stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                return;
            }
            let (from, to) = if s.wrong_interval { (0, to - from) } else { (from, to) };
            s.in_flight += 1;
            s.max_in_flight = s.max_in_flight.max(s.in_flight);
            let head = format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {from}-{to}/{len}\r\nConnection: close\r\n\r\n",
                to - from + 1
            );
            let _ = stream.write_all(head.as_bytes());
            (s.bytes[from as usize..=to as usize].to_vec(), s.hang_once_after.take(), s.rate)
        };
        // A request ends before its last piece: the client may ask again as soon as it has it.
        let mut counted = true;
        let mut sent = 0;
        let pieces = body.chunks(4096).count();
        for (i, piece) in body.chunks(4096).enumerate() {
            if hang.is_some_and(|after| sent >= after) {
                std::thread::sleep(Duration::from_secs(10));
                break;
            }
            if let Some(rate) = rate {
                std::thread::sleep(Duration::from_secs_f64(piece.len() as f64 / rate as f64));
            }
            if i + 1 == pieces {
                server.lock().unwrap().in_flight -= 1;
                counted = false;
            }
            if stream.write_all(piece).is_err() {
                break;
            }
            sent += piece.len();
        }
        if counted {
            server.lock().unwrap().in_flight -= 1;
        }
    }

    pub(crate) const SETTINGS: Settings = Settings {
        chunk: 64 * 1024,
        parallel: 2,
        min_fetch: 16 * 1024,
        stall: Duration::from_millis(300),
        retries: 3,
        throttle_window: Duration::from_millis(500),
        renew_before: Duration::from_secs(1),
        read_timeout: Duration::from_secs(1),
    };

    pub(crate) fn runtime() -> tokio::runtime::Handle {
        static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
        RUNTIME
            .get_or_init(|| tokio::runtime::Builder::new_multi_thread().enable_all().build().unwrap())
            .handle()
            .clone()
    }

    pub(crate) fn streams() -> Streams {
        Streams::new(reqwest::Client::new(), runtime(), SETTINGS)
    }

    pub(crate) fn source(url: &str, token: &str) -> Source {
        Source { url: format!("{url}{token}"), size: SIZE as u64, headers: vec![], expires: None, min_rate: None }
    }

    const PATH: &str = "videos/y/Col.mp4";

    fn requests(server: &Mutex<Server>) -> Vec<(String, u64, u64)> {
        server.lock().unwrap().requests.clone()
    }

    /// Waits up to 5 s for `done`.
    fn eventually(done: impl Fn() -> bool) {
        let until = Instant::now() + Duration::from_secs(5);
        while !done() {
            assert!(Instant::now() < until, "not within 5 s");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn rejects_the_wrong_bytes_before_they_reach_the_cache() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        server.lock().unwrap().wrong_interval = true;
        assert!(matches!(streams.read(PATH, 4, 4, 0), Err(ReadError::Failed(_))));
        assert_eq!(streams.state(PATH).unwrap().cached, 0);
        server.lock().unwrap().wrong_interval = false;
        assert_eq!(streams.read(PATH, 4, 4, 0).unwrap(), data()[4..8]);
    }

    #[test]
    fn legacy_intervals_are_rebuilt_only_for_the_cache_opened_online() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let cache = dir.path().join("cache");
        std::fs::write(&cache, vec![0; SIZE]).unwrap();
        let old = serde_json::json!({ "size": SIZE, "ranges": [[0, SIZE]] });
        std::fs::write(ranges_file(&cache), old.to_string()).unwrap();
        let streams = streams();
        assert_eq!(streams.open_cached(PATH, &cache).unwrap(), None);
        assert!(cache.exists());
        streams.open(PATH, &cache, source(&serve(server), "a"), |_| {}).unwrap();
        assert_eq!(streams.state(PATH).unwrap().cached, 0);
        assert_eq!(streams.read(PATH, 0, 10, 0).unwrap(), data()[..10]);
    }

    #[test]
    fn the_opening_probe_returns_a_rate_and_leaves_the_bytes_for_playback() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        assert!(streams.probe(PATH, 64_000).unwrap() > 0);
        assert_eq!(streams.state(PATH).unwrap().cached, 64_000);
        let before = requests(&server).len();
        assert_eq!(streams.probe(PATH, 64_000).unwrap(), 0, "no network sample");
        assert_eq!(streams.read(PATH, 0, 1000, 0).unwrap(), data()[..1000]);
        assert_eq!(requests(&server).len(), before);
        streams.close(PATH);
        assert_eq!(streams.probe(PATH, 64_000), Err(ReadError::Closed));
    }

    #[test]
    fn probe_counts_only_gaps_in_the_sample_even_when_the_minimum_fetch_is_larger() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&serve(server.clone()), "a"), |_| {}).unwrap();
        streams.read(PATH, 0, 64_000, 0).unwrap();
        // One new byte in the sample and a timing floor of 1 ms. The fetch itself is 16 KiB.
        let rate = streams.probe(PATH, 64_001).unwrap();
        assert!((1..=1000).contains(&rate), "rate: {rate}");
        assert_eq!(requests(&server)[1].1, 64_000);
    }

    #[test]
    fn an_overlong_unframed_body_cannot_finish_a_cache() {
        let dir = tempfile::tempdir().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/video", listener.local_addr().unwrap());
        let sender = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut request = [0; 1024];
            assert!(socket.read(&mut request).unwrap() > 0);
            socket.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-3/4\r\nConnection: close\r\n\r\nABCDE").unwrap();
        });
        let streams = streams();
        let cache = dir.path().join("cache");
        streams.open(PATH, &cache, Source { size: 4, ..source(&url, "") }, |_| {}).unwrap();
        assert!(matches!(streams.read(PATH, 0, 4, 0), Err(ReadError::Failed(_))));
        sender.join().unwrap();
        streams.close(PATH);
        assert_eq!(streams.open_cached(PATH, &cache).unwrap(), None);
    }

    #[test]
    fn only_a_complete_cache_can_be_reopened_offline_and_saved() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let cache = dir.path().join("cache");
        let streams = streams();
        let url = serve(server.clone());
        streams.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
        streams.read(PATH, 500_000, 20_000, 0).unwrap();
        streams.close(PATH);
        assert_eq!(streams.open_cached(PATH, &cache).unwrap(), None);
        streams.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
        assert_eq!(streams.state(PATH).unwrap().cached, 20_000);
        streams.read(PATH, 0, SIZE as u64, 0).unwrap();
        streams.close(PATH);
        let before = requests(&server).len();
        assert_eq!(streams.open_cached(PATH, &cache).unwrap(), Some(SIZE as u64));
        let target = dir.path().join("video.mp4");
        streams.save_stream(PATH, &target, || false, |_, _| {}).unwrap();
        assert_eq!(std::fs::read(target).unwrap(), data());
        assert_eq!(requests(&server).len(), before);
    }

    #[test]
    fn cancelling_a_save_does_not_wait_for_a_stalled_source_or_close_playback() {
        let dir = tempfile::tempdir().unwrap();
        let server = server();
        let url = serve(server.clone());
        let target = dir.path().join("offline.mp4");
        let mut settings = SETTINGS;
        settings.stall = Duration::from_secs(5);
        let streams = Streams::new(reqwest::Client::new(), runtime(), settings);
        server.lock().unwrap().hang_once_after = Some(0);
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        let started = Instant::now();
        let result = streams.save_stream(PATH, &target, || !requests(&server).is_empty(), |_, _| {});
        assert!(result.unwrap_err().contains("cancelled"));
        assert!(started.elapsed() < Duration::from_secs(2));
        assert!(!target.exists());
        assert!(streams.state(PATH).is_some());
        streams.close(PATH);
    }

    #[test]
    fn saving_fills_only_gaps_and_a_complete_cache_needs_no_request() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        let target = dir.path().join("offline.mp4");
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        streams.read(PATH, 0, 40_000, 0).unwrap();
        assert!(streams.save_stream(PATH, &target, || true, |_, _| {}).is_err());
        assert!(!target.exists());
        streams.save_stream(PATH, &target, || false, |_, _| {}).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), data());
        assert!(requests(&server)[1..].iter().all(|(_, start, _)| *start >= 40_000));
        let before = requests(&server).len();
        let other = dir.path().join("second.mp4");
        streams.save_stream(PATH, &other, || false, |_, _| {}).unwrap();
        streams.close(PATH);
        assert_eq!(requests(&server).len(), before);
        assert_eq!(std::fs::read(other).unwrap(), data());
    }

    #[test]
    fn reads_a_range_from_the_source_and_keeps_it_for_the_next_read() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        assert_eq!(streams.size(PATH), Some(SIZE as u64));
        assert_eq!(streams.read(PATH, 500_000, 1000, 0).unwrap(), data()[500_000..501_000]);
        let asked = requests(&server).len();
        assert_eq!(asked, 1);
        let (_, from, to) = requests(&server)[0].clone();
        assert_eq!((from, to + 1 - from), (500_000, SETTINGS.min_fetch), "at least min_fetch");
        assert_eq!(streams.read(PATH, 500_100, 500, 0).unwrap(), data()[500_100..500_600]);
        assert_eq!(requests(&server).len(), asked, "read from the cache");
    }

    #[test]
    fn a_cache_opened_again_reads_without_the_network() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let cache = dir.path().join("cache");
        let first = streams();
        first.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
        first.read(PATH, 0, 40_000, 0).unwrap();
        first.close(PATH);
        assert_eq!(first.size(PATH), None);
        let asked = requests(&server).len();
        let again = streams();
        again.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
        assert_eq!(again.read(PATH, 100, 30_000, 0).unwrap(), data()[100..30_100]);
        assert_eq!(requests(&server).len(), asked);
        assert_eq!(again.state(PATH).unwrap().cached, 40_000);
    }

    #[test]
    fn fetches_only_the_missing_part_of_a_read() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        streams.read(PATH, 0, 20_000, 0).unwrap();
        assert_eq!(streams.read(PATH, 10_000, 30_000, 0).unwrap(), data()[10_000..40_000]);
        let (_, from, _) = requests(&server).last().cloned().unwrap();
        assert_eq!(from, 20_000);
    }

    #[test]
    fn a_cache_of_another_size_starts_over() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let cache = dir.path().join("cache");
        std::fs::write(&cache, vec![7u8; 1000]).unwrap();
        std::fs::write(ranges_file(&cache), r#"{"size":1000,"ranges":[[0,1000]]}"#).unwrap();
        let streams = streams();
        streams.open(PATH, &cache, source(&url, "a"), |_| {}).unwrap();
        assert_eq!(streams.state(PATH).unwrap().cached, 0);
        assert_eq!(streams.read(PATH, 0, 100, 0).unwrap(), data()[..100]);
    }

    #[test]
    fn reads_ahead_the_window_the_player_names_two_chunks_at_a_time() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        server.lock().unwrap().rate = Some(2_000_000);
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        streams.read(PATH, 0, 1000, 400_000).unwrap();
        eventually(|| streams.holds(PATH, 0..401_000));
        let ahead = &requests(&server)[1..];
        assert!(ahead.iter().all(|(_, from, to)| to + 1 - from <= SETTINGS.chunk), "{ahead:?}");
        assert!(ahead.iter().all(|(_, _, to)| *to < 401_000), "nothing past the window: {ahead:?}");
        assert_eq!(server.lock().unwrap().max_in_flight, 2);
    }

    #[test]
    fn a_jump_cancels_the_chunks_ahead_outside_the_new_window() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        server.lock().unwrap().rate = Some(200_000);
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        streams.read(PATH, 0, 1000, 600_000).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        streams.read(PATH, 900_000, 1000, 50_000).unwrap();
        eventually(|| streams.holds(PATH, 900_000..951_000));
        std::thread::sleep(Duration::from_millis(300));
        assert!(!streams.holds(PATH, 0..601_000), "the old window was left");
        let late = requests(&server).iter().filter(|(_, from, _)| *from > 200_000 && *from < 900_000).count();
        assert_eq!(late, 0, "no chunk of the old window started after the jump");
    }

    #[test]
    fn a_request_that_hangs_is_made_again_where_it_stopped() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        server.lock().unwrap().hang_once_after = Some(20_480);
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        assert_eq!(streams.read(PATH, 0, 60_000, 0).unwrap(), data()[..60_000]);
        let asked = requests(&server);
        assert_eq!(asked.len(), 2, "{asked:?}");
        assert_eq!(asked[1].1, 20_480);
    }

    #[test]
    fn a_refused_url_holds_the_read_until_a_new_one_comes() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = Arc::new(Streams::new(
            reqwest::Client::new(),
            runtime(),
            Settings { read_timeout: Duration::from_secs(5), ..SETTINGS },
        ));
        let heard = Arc::new(Mutex::new(Vec::new()));
        let log = heard.clone();
        streams
            .open(PATH, &dir.path().join("cache"), source(&url, "old"), move |state| {
                log.lock().unwrap().push(state.needs_url.clone())
            })
            .unwrap();
        let reader = {
            let streams = streams.clone();
            std::thread::spawn(move || streams.read(PATH, 1000, 2000, 0))
        };
        eventually(|| streams.state(PATH).unwrap().needs_url == Some(Need::Refused(403)));
        assert!(streams.state(PATH).unwrap().buffering);
        assert!(heard.lock().unwrap().contains(&Some(Need::Refused(403))));
        streams.renew(PATH, source(&url, "a")).unwrap();
        assert_eq!(reader.join().unwrap().unwrap(), data()[1000..3000]);
        assert!(!streams.state(PATH).unwrap().buffering);
        assert!(!streams.state(PATH).unwrap().interrupted);
        assert_eq!(streams.state(PATH).unwrap().needs_url, None);
        assert_eq!(requests(&server).last().unwrap().0, "a");
    }

    #[test]
    fn a_read_without_a_new_url_fails_after_its_time() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "old"), |_| {}).unwrap();
        let started = Instant::now();
        assert_eq!(streams.read(PATH, 0, 100, 0), Err(ReadError::TimedOut));
        assert!(started.elapsed() >= SETTINGS.read_timeout);
        assert!(!streams.state(PATH).unwrap().buffering);
        assert!(streams.state(PATH).unwrap().interrupted);
    }

    #[test]
    fn a_new_url_of_another_size_fails_the_stream() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source(&url, "a"), |_| {}).unwrap();
        let other = Source { size: 5, ..source(&url, "a") };
        assert!(streams.renew(PATH, other).is_err());
        assert!(streams.state(PATH).unwrap().failed.is_some());
        assert!(matches!(streams.read(PATH, 0, 100, 0), Err(ReadError::Failed(_))));
    }

    #[test]
    fn says_when_its_url_will_expire() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        let url = serve(server.clone());
        let streams = streams();
        let heard = Arc::new(Mutex::new(Vec::new()));
        let log = heard.clone();
        let expires = SystemTime::now() + SETTINGS.renew_before + Duration::from_millis(300);
        let expiring = Source { expires: Some(expires), ..source(&url, "a") };
        streams
            .open(PATH, &dir.path().join("cache"), expiring, move |s| log.lock().unwrap().push(s.needs_url.clone()))
            .unwrap();
        assert_eq!(streams.state(PATH).unwrap().needs_url, None);
        eventually(|| streams.state(PATH).unwrap().needs_url == Some(Need::Expiring));
        assert!(heard.lock().unwrap().contains(&Some(Need::Expiring)));
        streams.renew(PATH, source(&url, "a")).unwrap();
        assert_eq!(streams.state(PATH).unwrap().needs_url, None);
    }

    #[test]
    fn short_fetches_contribute_to_the_same_bandwidth_measurement() {
        let dir = tempfile::tempdir().unwrap();
        let streams = streams();
        streams.open(PATH, &dir.path().join("cache"), source("http://localhost", "a"), |_| {}).unwrap();
        let stream = streams.get(PATH).unwrap();
        let mut inner = stream.inner.lock().unwrap();
        for id in 0..2 {
            inner.fetches.push(Fetch { id, range: 0..1000, waited: true, abort: None });
            inner.busy_since = Some(Instant::now() - Duration::from_secs(12));
            inner.arrived += 1000;
            let rate = inner.measure(Duration::from_secs(20));
            if id == 0 {
                assert_eq!(rate, None);
            } else {
                assert!(matches!(rate, Some(80..=84)), "{rate:?}");
            }
            inner.remove_fetch(id);
        }
    }

    #[test]
    fn reports_a_sustained_rate_excluding_cached_reads() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        server.lock().unwrap().rate = Some(120_000);
        let url = serve(server.clone());
        let streams = streams();
        let rates = Arc::new(Mutex::new(Vec::new()));
        let log = rates.clone();
        let fast = Source { min_rate: Some(5_000), ..source(&url, "a") };
        streams.open(PATH, &dir.path().join("cache"), fast, move |s| {
            if let Some(rate) = s.bytes_per_second {
                log.lock().unwrap().push(rate);
            }
        }).unwrap();
        streams.read(PATH, 0, 1000, 500_000).unwrap();
        eventually(|| !rates.lock().unwrap().is_empty());
        assert!(rates.lock().unwrap()[0] > 5_000);
        assert_eq!(streams.state(PATH).unwrap().needs_url, None);
    }

    #[test]
    fn says_when_its_url_is_throttled() {
        let (dir, server) = (tempfile::tempdir().unwrap(), server());
        server.lock().unwrap().rate = Some(100_000);
        let url = serve(server.clone());
        let streams = streams();
        let slow = Source { min_rate: Some(1_000_000), ..source(&url, "a") };
        streams.open(PATH, &dir.path().join("cache"), slow, |_| {}).unwrap();
        streams.read(PATH, 0, 1000, 500_000).unwrap();
        eventually(|| streams.state(PATH).unwrap().needs_url == Some(Need::Throttled));
    }
}
