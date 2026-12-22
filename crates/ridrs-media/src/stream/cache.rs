// SPDX-License-Identifier: AGPL-3.0-or-later

//! The sparse file, its checked interval index and publication on close.

use super::{ReadError, Stream};
use rangemap::RangeSet;
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

// Earlier indices knew offsets but did not check which interval the server actually returned.
const CACHE_VERSION: u64 = 2;
/// Only trust checked ranges of this representation. A malformed index is rebuilt on demand.
pub(super) fn checked_intervals(cache: &Path, size: u64) -> Option<RangeSet<u64>> {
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
pub(super) fn open_cache(cache: &Path, size: u64) -> Result<(File, RangeSet<u64>), String> {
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

pub(super) fn ranges_file(cache: &Path) -> PathBuf {
    let mut name = cache.as_os_str().to_owned();
    name.push(".ranges.json");
    PathBuf::from(name)
}

impl Stream {
    pub(super) fn cached_bytes(&self, start: u64, end: u64) -> Result<Vec<u8>, ReadError> {
        let mut body = vec![0; end.saturating_sub(start) as usize];
        let mut file = self.file.lock().unwrap();
        file.seek(SeekFrom::Start(start))
            .and_then(|_| file.read_exact(&mut body))
            .map_err(|e| ReadError::Failed(e.to_string()))?;
        Ok(body)
    }
    pub(super) fn write(&self, at: u64, bytes: &[u8]) -> Result<(), String> {
        let mut file = self.file.lock().unwrap();
        file.seek(SeekFrom::Start(at))
            .and_then(|_| file.write_all(bytes))
            .map_err(|e| e.to_string())
    }

    /// Saves the ranges the cache holds beside it.
    pub(super) fn save(&self, closing: bool) {
        let _one = self.saving.lock().unwrap();
        let (size, ranges) = {
            let inner = self.inner.lock().unwrap();
            if inner.closed && !closing {
                return;
            }
            (
                inner.source.size,
                inner
                    .have
                    .iter()
                    .map(|r| [r.start, r.end])
                    .collect::<Vec<_>>(),
            )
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
