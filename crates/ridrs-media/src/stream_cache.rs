// SPDX-License-Identifier: AGPL-3.0-or-later

//! The cache of streamed videos as a whole (ADR 0178): every stream's cache below one folder,
//! each a file with `<cache>.ranges.json` beside it. What it holds is the sum of the ranges they
//! list. Over its limit, the caches used longest ago leave it, never one of a stream that is open.
//! A cache counts as used when it was opened, closed or written last: the newer modification time
//! of its file and its list. The limit lies in `limit.json` in the folder; 20 GB without one.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// The limit of a cache that was never given one: 20 GB.
pub const DEFAULT_LIMIT: u64 = 20_000_000_000;
const LIMIT_FILE: &str = "limit.json";
const LIST_SUFFIX: &str = ".ranges.json";

struct Entry {
    cache: PathBuf,
    bytes: u64,
    used: SystemTime,
}

fn modified(path: &Path) -> SystemTime {
    path.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH)
}

/// Every cache below `dir`, with the bytes its list names.
fn entries(dir: &Path) -> Vec<Entry> {
    let mut found = Vec::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        let Ok(read) = std::fs::read_dir(&folder) else { continue };
        for item in read.flatten() {
            let path = item.path();
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            let Some(name) = path.to_str().and_then(|p| p.strip_suffix(LIST_SUFFIX)) else { continue };
            let cache = PathBuf::from(name);
            let bytes = std::fs::read(&path)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
                .map(|list| {
                    list["ranges"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|r| Some(r[1].as_u64()?.saturating_sub(r[0].as_u64()?)))
                        .sum()
                })
                .unwrap_or(0);
            let used = modified(&path).max(modified(&cache));
            found.push(Entry { cache, bytes, used });
        }
    }
    found
}

/// Bytes the caches below `dir` hold.
pub fn usage(dir: &Path) -> u64 {
    entries(dir).iter().map(|entry| entry.bytes).sum()
}

/// The limit of the caches below `dir`, in bytes.
pub fn limit(dir: &Path) -> u64 {
    std::fs::read(dir.join(LIMIT_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .and_then(|value| value["bytes"].as_u64())
        .filter(|bytes| *bytes > 0)
        .unwrap_or(DEFAULT_LIMIT)
}

/// Keeps `bytes` as the limit of the caches below `dir`.
pub fn set_limit(dir: &Path, bytes: u64) -> Result<(), String> {
    if bytes == 0 {
        return Err("A limit of 0 bytes keeps no video".into());
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(LIMIT_FILE), serde_json::json!({ "bytes": bytes }).to_string())
        .map_err(|e| e.to_string())
}

/// Removes the caches used longest ago until those below `dir` hold no more than `limit` bytes;
/// never one in `open`. Answers the bytes removed.
pub fn make_room(dir: &Path, limit: u64, open: &[PathBuf]) -> u64 {
    let mut all = entries(dir);
    let mut held: u64 = all.iter().map(|entry| entry.bytes).sum();
    all.sort_by_key(|entry| entry.used);
    let mut freed = 0;
    for entry in all {
        if held <= limit {
            break;
        }
        if open.contains(&entry.cache) {
            continue;
        }
        if remove(dir, &entry.cache) {
            held -= entry.bytes;
            freed += entry.bytes;
        }
    }
    freed
}

/// Removes every cache below `dir` but those in `open`.
pub fn clear(dir: &Path, open: &[PathBuf]) {
    for entry in entries(dir) {
        if !open.contains(&entry.cache) {
            remove(dir, &entry.cache);
        }
    }
}

/// Removes a cache and its list, then the folders it leaves empty up to `dir`.
fn remove(dir: &Path, cache: &Path) -> bool {
    // Keep the index for a later retry if the data file could not be removed.
    let removed = match std::fs::remove_file(cache) {
        Ok(()) => true,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(_) => return false,
    };
    let mut list = cache.as_os_str().to_owned();
    list.push(LIST_SUFFIX);
    let _ = std::fs::remove_file(PathBuf::from(list));
    let mut folder = cache.parent();
    while let Some(current) = folder {
        if current == dir || !current.starts_with(dir) || std::fs::remove_dir(current).is_err() {
            break;
        }
        folder = current.parent();
    }
    removed
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::time::Duration;

    /// A cache of `size` bytes holding `held` of them, used `age` seconds ago.
    fn cache(dir: &Path, path: &str, size: u64, held: u64, age: u64) -> PathBuf {
        let cache = dir.join(path);
        std::fs::create_dir_all(cache.parent().unwrap()).unwrap();
        let file = File::create(&cache).unwrap();
        file.set_len(size).unwrap();
        let list = PathBuf::from(format!("{}{LIST_SUFFIX}", cache.display()));
        std::fs::write(&list, serde_json::json!({ "size": size, "ranges": [[0, held]] }).to_string()).unwrap();
        let when = SystemTime::now() - Duration::from_secs(age);
        file.set_modified(when).unwrap();
        File::options().write(true).open(&list).unwrap().set_modified(when).unwrap();
        cache
    }

    #[test]
    fn failed_removal_does_not_count_as_free_space() {
        let dir = tempfile::tempdir().unwrap();
        let path = cache(dir.path(), "a.mp4", 100, 100, 0);
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap(); // remove_file now fails even for privileged test users.
        assert_eq!(make_room(dir.path(), 0, &[]), 0);
        assert_eq!(usage(dir.path()), 100);
    }

    #[test]
    fn the_cache_holds_the_bytes_its_lists_name() {
        let dir = tempfile::tempdir().unwrap();
        cache(dir.path(), "videos/a/A.mp4", 1000, 300, 10);
        cache(dir.path(), "videos/b/B.webm", 5000, 1200, 20);
        std::fs::write(dir.path().join("other.txt"), b"not a cache").unwrap();
        assert_eq!(usage(dir.path()), 1500);
        assert_eq!(usage(&dir.path().join("missing")), 0);
    }

    #[test]
    fn the_limit_is_20_gb_until_one_is_set_and_kept() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(limit(dir.path()), DEFAULT_LIMIT);
        set_limit(dir.path(), 50_000_000_000).unwrap();
        assert_eq!(limit(dir.path()), 50_000_000_000);
        assert!(set_limit(dir.path(), 0).is_err());
    }

    #[test]
    fn over_the_limit_the_caches_used_longest_ago_leave_never_an_open_one() {
        let dir = tempfile::tempdir().unwrap();
        let oldest = cache(dir.path(), "videos/a/A.mp4", 1000, 400, 300);
        let open = cache(dir.path(), "videos/b/B.mp4", 1000, 400, 200);
        let older = cache(dir.path(), "videos/c/C.mp4", 1000, 400, 100);
        let newest = cache(dir.path(), "videos/d/D.mp4", 1000, 400, 10);
        assert_eq!(make_room(dir.path(), 900, &[open.clone()]), 800);
        assert!(!oldest.exists() && !older.exists());
        assert!(open.exists() && newest.exists());
        assert!(!dir.path().join("videos/a").exists(), "its empty folder goes too");
        assert!(dir.path().join("videos").exists());
        assert_eq!(usage(dir.path()), 800);
        assert_eq!(make_room(dir.path(), 900, &[]), 0, "under the limit nothing leaves");
    }

    #[test]
    fn clearing_removes_every_cache_but_the_open_ones() {
        let dir = tempfile::tempdir().unwrap();
        let open = cache(dir.path(), "videos/b/B.mp4", 1000, 400, 200);
        cache(dir.path(), "videos/a/A.mp4", 1000, 400, 300);
        set_limit(dir.path(), 7_000_000_000).unwrap();
        clear(dir.path(), &[open.clone()]);
        assert_eq!(usage(dir.path()), 400);
        assert!(open.exists());
        assert_eq!(limit(dir.path()), 7_000_000_000, "the limit stays");
    }
}
