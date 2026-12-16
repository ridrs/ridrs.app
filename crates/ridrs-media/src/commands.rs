// SPDX-License-Identifier: AGPL-3.0-or-later

//! The Tauri commands of `storage-media-tauri`, `data-fetch-tauri` and `data-archive-tauri`. The
//! media root is `media` in the app data directory, or for videos and music the place the rider
//! chose (place.rs, ADR 0131); the `ridrs-media://` scheme (protocol.rs) serves it to the WebView,
//! by range for the video world, and the videos it streams (`media_stream_*`, ADR 0178).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};

use crate::place::{Held, Place, Places};
use crate::stream::{self, Streams};
use crate::stream_cache;
use crate::{archive, fetch, files, paths, ride};

/// The HTTP client of all downloads and the cancel flags of the running ones, by job id.
#[derive(Default)]
pub struct MediaState {
    client: reqwest::Client,
    running: Mutex<HashMap<String, Arc<AtomicBool>>>,
    places: OnceLock<Arc<Places>>,
    moving: Mutex<Option<Arc<Moving>>>,
}

/// The move of the media under way (ADR 0131). It outlives a reload of the page: the page's next
/// `media_place_move` joins it (as ADR 0112 for programs).
struct Moving {
    listener: Mutex<Channel<Progress>>,
    result: Mutex<Option<Result<bool, String>>>,
    ended: Condvar,
}

/// How far a download, a copy or an unpacking is, at most four times a second.
#[derive(Clone, Serialize)]
pub struct Progress {
    received: u64,
    size: Option<u64>,
}

const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);

/// Sends progress over `channel` at most four times a second, and always once it is complete.
pub fn throttled(channel: Channel<Progress>) -> impl FnMut(u64, Option<u64>) {
    let mut last = Instant::now() - PROGRESS_INTERVAL;
    move |received, size| {
        if last.elapsed() >= PROGRESS_INTERVAL || size == Some(received) {
            last = Instant::now();
            let _ = channel.send(Progress { received, size });
        }
    }
}

/// Where the media lies (place.rs): `media` in the app data directory, or where the rider chose.
pub fn places(app: &AppHandle) -> Result<Arc<Places>, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let open = || Arc::new(Places::new(data.join("media"), data.join("media-place.json")));
    Ok(app.state::<MediaState>().places.get_or_init(open).clone())
}

/// The root the media path lies below now; it stays there until the answer is dropped.
pub fn hold(app: &AppHandle, path: &str) -> Result<Held, String> {
    places(app)?.hold(path)
}

/// The app's own media folder, for `MediaFiles.location`, wherever the media lies (ADR 0131).
#[tauri::command]
pub fn media_root(app: AppHandle) -> Result<String, String> {
    let root: PathBuf = places(&app)?.device().to_path_buf();
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root.to_string_lossy().into_owned())
}

/// Where the videos and music lie (ADR 0131).
#[tauri::command(async)]
pub fn media_place(app: AppHandle) -> Result<Place, String> {
    places(&app)?.read()
}

/// Makes the app's own folder their place; `media_place_choose` (in the app) asks for another.
#[tauri::command(async)]
pub fn media_place_device(app: AppHandle) -> Result<(), String> {
    places(&app)?.use_device()
}

/// Moves what lies in the place before, or joins the move under way; answers once it ended,
/// whether all was moved (`false` after `media_place_cancel`).
#[tauri::command]
pub async fn media_place_move(
    app: AppHandle,
    state: State<'_, MediaState>,
    on_progress: Channel<Progress>,
) -> Result<bool, String> {
    let moving = {
        let mut current = state.moving.lock().map_err(|e| e.to_string())?;
        if let Some(moving) = current.as_ref() {
            *moving.listener.lock().map_err(|e| e.to_string())? = on_progress;
            moving.clone()
        } else {
            let places = places(&app)?;
            places.prepare();
            let moving = Arc::new(Moving {
                listener: Mutex::new(on_progress),
                result: Mutex::new(None),
                ended: Condvar::new(),
            });
            *current = Some(moving.clone());
            let run = moving.clone();
            let app = app.clone();
            std::thread::spawn(move || {
                let mut last = Instant::now() - PROGRESS_INTERVAL;
                // A panic, too, ends the move: no one waits for it forever.
                let moved = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    places.move_rest(|received, size| {
                        if last.elapsed() >= PROGRESS_INTERVAL || received == size {
                            last = Instant::now();
                            if let Ok(listener) = run.listener.lock() {
                                let _ = listener.send(Progress { received, size: Some(size) });
                            }
                        }
                    })
                }));
                // Over before its end is told: a move after it starts anew.
                let state = app.state::<MediaState>();
                *state.moving.lock().unwrap_or_else(|e| e.into_inner()) = None;
                *run.result.lock().unwrap_or_else(|e| e.into_inner()) =
                    Some(moved.unwrap_or_else(|_| Err("The move ended unexpectedly: restart ridrs".into())));
                run.ended.notify_all();
            });
            moving
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = moving.result.lock().map_err(|e| e.to_string())?;
        loop {
            match result.as_ref() {
                Some(result) => return result.clone(),
                None => result = moving.ended.wait(result).map_err(|e| e.to_string())?,
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Stops the move under way; everything can still be used.
#[tauri::command(async)]
pub fn media_place_cancel(app: AppHandle) -> Result<(), String> {
    places(&app)?.cancel();
    Ok(())
}

/// Holds the move of the media, such as during a ride, or lets it go on.
#[tauri::command(async)]
pub fn media_place_pause(app: AppHandle, paused: bool) -> Result<(), String> {
    places(&app)?.pause(paused);
    Ok(())
}

#[tauri::command(async)]
pub fn media_exists(app: AppHandle, path: String) -> Result<bool, String> {
    files::exists(hold(&app, &path)?.root(), &path)
}

/// Raw bytes, not a JSON array of numbers. Below a route's folder also an entry of its package
/// (`ride.rs`, ADR 0094), whole up to `MAX_WHOLE`.
#[tauri::command(async)]
pub fn media_read(app: AppHandle, path: String) -> Result<Response, String> {
    let held = hold(&app, &path)?;
    let root = held.root();
    if !paths::resolve(root, &path)?.is_file() {
        if let Some((folder, name)) = ride::package_entry(root, &path)? {
            return ride::read(root, &folder, &name, crate::protocol::MAX_WHOLE).map(Response::new);
        }
    }
    files::read(root, &path).map(Response::new)
}

#[tauri::command(async)]
pub fn media_write(app: AppHandle, path: String, bytes: Vec<u8>) -> Result<(), String> {
    files::write(hold(&app, &path)?.root(), &path, &bytes)
}

/// Writes the raw body of the request to the media path in its `x-media-path` header
/// (percent-encoded): a large file without a JSON array of its bytes.
#[tauri::command(async)]
pub fn media_write_raw(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("media_write_raw takes the file's bytes as its body".into());
    };
    let header = request
        .headers()
        .get("x-media-path")
        .and_then(|value| value.to_str().ok())
        .ok_or("media_write_raw needs the header x-media-path")?;
    let path = crate::protocol::percent_decode(header).ok_or("x-media-path is not percent-encoded UTF-8")?;
    files::write(hold(&app, &path)?.root(), &path, bytes)
}

#[tauri::command(async)]
pub fn media_move(app: AppHandle, from: String, to: String) -> Result<(), String> {
    let (held, _target) = places(&app)?.hold_both(&from, &to)?;
    files::rename(held.root(), &from, &to)
}

#[tauri::command(async)]
pub fn media_remove(app: AppHandle, path: String) -> Result<(), String> {
    files::remove(hold(&app, &path)?.root(), &path)
}

/// An entry of a video route's folder, as `MediaFiles.entries` names it.
#[derive(Serialize)]
pub struct MediaEntry {
    path: String,
    size: u64,
    /// For an entry of the package: whether it is stored; none for a file of the folder.
    #[serde(skip_serializing_if = "Option::is_none")]
    stored: Option<bool>,
}

/// The entries of the video route in the media folder `folder` (`ride.rs`, ADR 0094); a missing
/// folder has none.
#[tauri::command(async)]
pub fn media_entries(app: AppHandle, folder: String) -> Result<Vec<MediaEntry>, String> {
    let places = places(&app)?;
    // A folder above the routes is spread over two places while its routes are moved (ADR 0131).
    let held = if Places::in_one_place(&folder) { Some(places.hold(&folder)?) } else { None };
    let roots = match &held {
        Some(held) => vec![held.root().to_path_buf()],
        None => places.spread(&folder)?,
    };
    let mut entries = Vec::new();
    for root in &roots {
        if paths::resolve(root, &folder)?.is_dir() {
            entries.extend(ride::entries(root, &folder)?);
        }
    }
    Ok(entries
        .into_iter()
        .map(|entry| {
            let stored = match entry.place {
                ride::Place::File(_) => None,
                ride::Place::Stored { .. } => Some(true),
                ride::Place::Packed { .. } => Some(false),
            };
            MediaEntry { path: entry.path, size: entry.size, stored }
        })
        .collect())
}

/// Fetches `url` into the media path `target`, resumable (`fetch.rs`); `job` names it for a cancel.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn media_fetch(
    app: AppHandle,
    state: State<'_, MediaState>,
    job: String,
    url: String,
    target: String,
    expected_etag: Option<String>,
    on_progress: Channel<Progress>,
) -> Result<fetch::Fetched, String> {
    // Only what a source publishes over TLS: the command lies outside tauri-plugin-http's scope.
    if !url.starts_with("https://") {
        return Err(format!("{url}: only https downloads"));
    }
    // Held until the download ends: it writes where its route lies (ADR 0131).
    let held = hold(&app, &target)?;
    let target = paths::resolve(held.root(), &target)?;
    let cancel = Arc::new(AtomicBool::new(false));
    state.running.lock().map_err(|e| e.to_string())?.insert(job.clone(), cancel.clone());
    let result = fetch::fetch(
        &state.client,
        &target,
        &url,
        expected_etag.as_deref(),
        &cancel,
        throttled(on_progress),
    )
    .await;
    state.running.lock().map_err(|e| e.to_string())?.remove(&job);
    result
}

/// Stops a running download; its part stays for the next fetch.
#[tauri::command]
pub fn media_fetch_cancel(state: State<'_, MediaState>, job: String) -> Result<(), String> {
    if let Some(cancel) = state.running.lock().map_err(|e| e.to_string())?.get(&job) {
        cancel.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// Unpacks a ZIP of the media storage into a folder of it, off the async runtime, telling how
/// many of its files' bytes are unpacked.
#[tauri::command]
pub async fn media_extract(
    app: AppHandle,
    archive: String,
    directory: String,
    on_progress: Channel<Progress>,
) -> Result<Vec<String>, String> {
    // The archive lies beside the folder, in its unit, or in the folder itself.
    let (held, target) = places(&app)?.hold_both(&archive, &directory)?;
    let mut progress = throttled(on_progress);
    tauri::async_runtime::spawn_blocking(move || {
        let _target = target;
        archive::extract(held.root(), &archive, &directory, |received, size| progress(received, Some(size)))
    })
        .await
        .map_err(|e| e.to_string())?
}

/// A stream's source as the page gives it (`MediaStreamSource`): `expires` in milliseconds since 1970.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamSource {
    url: String,
    size: u64,
    #[serde(default)]
    headers: HashMap<String, String>,
    expires: Option<u64>,
    min_rate: Option<u64>,
}

/// A stream's state as the page reads it (`MediaStreamState`).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamState {
    size: u64,
    cached: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    bytes_per_second: Option<u64>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    buffering: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    interrupted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    needs_url: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    failed: Option<String>,
}

/// The stream's source, from what the page gave; only a URL over TLS, as for downloads.
fn stream_source(source: StreamSource) -> Result<stream::Source, String> {
    if !source.url.starts_with("https://") {
        return Err(format!("{}: only https streams", source.url));
    }
    Ok(stream::Source {
        url: source.url,
        size: source.size,
        headers: source.headers.into_iter().collect(),
        expires: source.expires.map(|ms| UNIX_EPOCH + Duration::from_millis(ms)),
        min_rate: source.min_rate,
    })
}

fn stream_state(state: &stream::State) -> StreamState {
    StreamState {
        size: state.size,
        cached: state.cached,
        bytes_per_second: state.bytes_per_second,
        buffering: state.buffering,
        interrupted: state.interrupted,
        needs_url: state.needs_url.as_ref().map(|need| match need {
            stream::Need::Expiring => "expiring",
            stream::Need::Refused(_) => "refused",
            stream::Need::Throttled => "throttled",
        }),
        failed: state.failed.clone(),
    }
}

/// Streams `source` at the media path `path` (ADR 0178), cached below `streams` in the app's own
/// media folder. `on_change` reports waiting reads, throughput, URL needs and failures.
#[tauri::command(async)]
pub fn media_stream_open(
    app: AppHandle,
    streams: State<'_, Streams>,
    path: String,
    source: StreamSource,
    on_change: Channel<StreamState>,
) -> Result<(), String> {
    paths::resolve(Path::new(""), &path)?;
    let dir = streams_dir(&app)?;
    let cache = paths::resolve(&dir, &path)?;
    streams.open(&path, &cache, stream_source(source)?, move |state| {
        let _ = on_change.send(stream_state(state));
    })?;
    stream_cache::make_room(&dir, stream_cache::limit(&dir), &streams.caches());
    Ok(())
}

/// The folder of the caches of streamed videos: in the app's own media folder, never on a share.
fn streams_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(places(app)?.device().join("streams"))
}

/// Measure the first ranges on a blocking worker, keeping the video bytes in the native cache.
#[tauri::command]
pub async fn media_stream_probe(app: AppHandle, path: String, bytes: u64) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Streams>().probe(&path, bytes).map_err(|e| format!("stream probe: {e:?}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Gives the stream at `path` a new URL.
#[tauri::command(async)]
pub fn media_stream_renew(streams: State<'_, Streams>, path: String, source: StreamSource) -> Result<(), String> {
    streams.renew(&path, stream_source(source)?)
}

#[tauri::command(async)]
pub fn media_stream_state(streams: State<'_, Streams>, path: String) -> Result<StreamState, String> {
    streams.state(&path).map(|state| stream_state(&state)).ok_or_else(|| format!("no stream at \"{path}\""))
}

/// Reopen an entire cached file before asking the source for a new URL.
#[tauri::command(async)]
pub fn media_stream_cached(app: AppHandle, streams: State<'_, Streams>, path: String) -> Result<Option<u64>, String> {
    let cache = paths::resolve(&streams_dir(&app)?, &path)?;
    streams.open_cached(&path, &cache)
}

/// Save the video where the rider keeps downloads. The blocking reader must run off
/// the async runtime threads so URL renewal and the network continue to make progress.
#[tauri::command]
pub async fn media_stream_save(
    app: AppHandle,
    path: String,
    job: String,
    on_progress: Channel<Progress>,
) -> Result<(), String> {
    let cancel = Arc::new(AtomicBool::new(false));
    let state = app.state::<MediaState>();
    state.running.lock().map_err(|e| e.to_string())?.insert(job.clone(), cancel.clone());
    let owner = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let held = hold(&owner, &path)?;
        let target = paths::resolve(held.root(), &path)?;
        owner.state::<Streams>().save_stream(
            &path, &target, || cancel.load(Ordering::Relaxed), throttled(on_progress),
        )
    }).await;
    state.running.lock().map_err(|e| e.to_string())?.remove(&job);
    result.map_err(|e| e.to_string())?
}

/// Ends the stream at `path`; its cache stays, within the cache's limit.
#[tauri::command(async)]
pub fn media_stream_close(app: AppHandle, streams: State<'_, Streams>, path: String) -> Result<(), String> {
    streams.close(&path);
    let dir = streams_dir(&app)?;
    stream_cache::make_room(&dir, stream_cache::limit(&dir), &streams.caches());
    Ok(())
}

/// What the cache of streamed videos holds, and its limit, in bytes.
#[derive(Serialize)]
pub struct StreamCacheUsage {
    bytes: u64,
    limit: u64,
}

#[tauri::command(async)]
pub fn media_stream_cache(app: AppHandle) -> Result<StreamCacheUsage, String> {
    let dir = streams_dir(&app)?;
    Ok(StreamCacheUsage { bytes: stream_cache::usage(&dir), limit: stream_cache::limit(&dir) })
}

/// Keeps `bytes` as the cache's limit and makes room under it at once.
#[tauri::command(async)]
pub fn media_stream_cache_limit(app: AppHandle, streams: State<'_, Streams>, bytes: u64) -> Result<(), String> {
    let dir = streams_dir(&app)?;
    stream_cache::set_limit(&dir, bytes)?;
    stream_cache::make_room(&dir, bytes, &streams.caches());
    Ok(())
}

/// Removes every streamed video from the cache but those being streamed.
#[tauri::command(async)]
pub fn media_stream_cache_clear(app: AppHandle, streams: State<'_, Streams>) -> Result<(), String> {
    stream_cache::clear(&streams_dir(&app)?, &streams.caches());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(json: &str) -> Result<stream::Source, String> {
        stream_source(serde_json::from_str(json).unwrap())
    }

    #[test]
    fn takes_a_streams_source_as_the_page_gives_it() {
        let taken = source(
            r#"{"url":"https://v.example/a","size":42,"headers":{"User-Agent":"x"},"expires":1765569600000,"minRate":9000}"#,
        )
        .unwrap();
        assert_eq!(taken.size, 42);
        assert_eq!(taken.headers, vec![("User-Agent".to_owned(), "x".to_owned())]);
        assert_eq!(taken.expires, Some(UNIX_EPOCH + Duration::from_secs(1_765_569_600)));
        assert_eq!(taken.min_rate, Some(9000));
        let bare = source(r#"{"url":"https://v.example/a","size":42}"#).unwrap();
        assert!(bare.headers.is_empty() && bare.expires.is_none() && bare.min_rate.is_none());
    }

    #[test]
    fn streams_only_over_tls() {
        assert!(source(r#"{"url":"http://v.example/a","size":42}"#).is_err());
    }

    #[test]
    fn tells_the_page_what_a_stream_needs() {
        let state = stream::State { size: 9, cached: 3, bytes_per_second: None, buffering: false, interrupted: false, needs_url: Some(stream::Need::Refused(403)), failed: None };
        assert_eq!(
            serde_json::to_value(stream_state(&state)).unwrap(),
            serde_json::json!({ "size": 9, "cached": 3, "needsUrl": "refused" })
        );
    }
}
